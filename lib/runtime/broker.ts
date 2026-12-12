import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { LocalState } from "../installed/local-state";
import { policyDigest } from "../installed/policy-proof";
import { parsePolicy } from "../validation";
import type { Policy, Observation } from "../model";
import { evaluateObservation } from "../evaluation";
import { activeGeneration, addGrant, ensureLedger, persistentGrant } from "./broker-ledger";
import { configFileGuard, parseRuntimeConfig, runtimeConfigHash, type RuntimeConfig, type Capability } from "./broker-config";
import { sendBrokerRequest, type BrokerTransport } from "./broker-network";

export { readRuntimeConfig, runtimeConfigHash, parseRuntimeConfig, type RuntimeConfig, type Capability } from "./broker-config";
export { listRuntimeGrants, revokeRuntimeGrant, type RuntimeGrant } from "./broker-ledger";

export type PermissionDecision = "once" | "always" | "deny";
export interface PermissionRequest {
  skillId:string; digest:string; configHash:string; operation:"external_api"; resource:string; destination:string;
  method:"GET" | "HEAD"; credential:string | null; reason:string;
}
export interface BrokerActivity {
  at:string; index:number; operation:"external_api";
  decision:"denied" | "once" | "always" | "granted";
  outcome:"requested" | "denied" | "completed" | "failed";
  status?:number;
}
export interface BrokerOptions {
  stateDirectory:string; skillRoot:string; skillId:string; digest:string; config:RuntimeConfig; signal:AbortSignal;
  prompt:(request:PermissionRequest,signal:AbortSignal)=>Promise<PermissionDecision>;
  onActivity?:(entry:BrokerActivity)=>void;
}
export type BrokerTestTransport = { send?:BrokerTransport; promptTimeoutMs?:number };

function abortable<T>(promise:Promise<T>,signal:AbortSignal):Promise<T> {
  return new Promise((resolve,reject)=>{
    const cancelled=()=>reject(new Error("Runtime request stopped."));
    if (signal.aborted) { cancelled(); return; }
    signal.addEventListener("abort",cancelled,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener("abort",cancelled));
  });
}

export class RuntimeBroker {
  private readonly state:LocalState;
  private readonly runtimeConfig:RuntimeConfig;
  private readonly approvedPolicy?:Policy;
  readonly configHash:string;
  private readonly generation:string;
  private readonly configFile:ReturnType<typeof configFileGuard>;
  private readonly controller=new AbortController();
  private readonly signal:AbortSignal;
  private readonly send:BrokerTransport;
  private readonly promptTimeoutMs:number;
  private closed=false;
  private busy=false;
  private requests=0;

  constructor(private readonly options:BrokerOptions, transport:BrokerTestTransport = {}) {
    this.configFile=configFileGuard(options.config);
    if (!this.configFile.current()) throw new Error("Runtime configuration changed. Review it again.");
    this.runtimeConfig=parseRuntimeConfig(options.config);
    this.configHash=runtimeConfigHash(this.runtimeConfig);
    this.signal=AbortSignal.any([options.signal,this.controller.signal]);
    this.send=transport.send ?? sendBrokerRequest;
    this.promptTimeoutMs=Math.max(1,Math.min(15_000,transport.promptTimeoutMs ?? 15_000));
    const root=realpathSync(options.skillRoot);
    const state=new LocalState(options.stateDirectory,[root]);
    this.state=state;
    try {
      state.database.exec("BEGIN IMMEDIATE");
      const approval=state.approval(options.skillId);
      if (!approval || approval.id !== state.id(root) || approval.directory !== root || approval.digest !== options.digest ||
        !/^[a-f\d]{64}$/.test(options.digest)) throw new Error("Runtime requires the current protected approval for this exact snapshot.");
      if (state.database.prepare("SELECT 1 FROM restores WHERE id=?").get(options.skillId)) throw new Error("Finish the pending restore before execution.");
      if (approval.policy) this.approvedPolicy=parsePolicy(JSON.stringify(approval.policy));
      if (approval.web && approval.policyVersion !== null) {
        if (!approval.web.policyDigest) throw new Error("Re-approve the reviewed report to obtain its policy proof before runtime use.");
        if (approval.web.policyDigest !== policyDigest(this.runtimeConfig.policy)) {
          throw new Error("The runtime configuration must contain the same policy as the approved workspace report.");
        }
      } else if (approval.policyVersion !== null && !this.approvedPolicy) {
        throw new Error("Re-approve this snapshot with its original policy rules before runtime use.");
      }
      ensureLedger(state.database);
      const signature=createHash("sha256").update(JSON.stringify([approval.digest,approval.approvedAt,approval.reportId,
        approval.policyVersion,approval.web?.policyDigest,this.approvedPolicy && policyDigest(this.approvedPolicy),
        approval.engine,approval.ruleset,this.configHash,this.configFile.stamp])).digest("hex");
      this.generation=activeGeneration(state.database,options.skillId,signature);
      state.database.exec("COMMIT");
    } catch (error) {
      try { state.database.exec("ROLLBACK"); } catch { /* A BEGIN failure opened no transaction. */ }
      state.database.close();
      throw error;
    }
  }

  private current() {
    if (this.signal.aborted || this.closed || !this.configFile.current()) return false;
    const row=this.state.database.prepare("SELECT generation FROM runtime_grant_contexts WHERE skill_id=?").get(this.options.skillId);
    return row?.generation === this.generation && !this.state.database.prepare("SELECT 1 FROM restores WHERE id=?").get(this.options.skillId);
  }

  private allowed(cap:Capability) {
    const observed:Observation={id:"runtime",operation:"external_api",api:"nimoros.request",file:"runtime",line:1,code:"",
      confidence:"Observed broker request",destination:new URL(cap.url).origin,method:cap.method,credential:cap.credential || null,
      placement:cap.credential ? "authorization" : null,headerName:cap.credential ? "Authorization" : undefined};
    return evaluateObservation(observed,this.runtimeConfig.policy).status !== "violation" &&
      (!this.approvedPolicy || evaluateObservation(observed,this.approvedPolicy).status !== "violation");
  }

  private event(index:number,decision:BrokerActivity["decision"],outcome:BrokerActivity["outcome"],status?:number) {
    this.options.onActivity?.({at:new Date().toISOString(),index:Number.isSafeInteger(index) && index>=0 && index<32 ? index : -1,
      operation:"external_api",decision,outcome,...(status!==undefined&&{status})});
  }

  async request(index:number):Promise<number> {
    const deny=()=>{this.event(index,"denied","denied"); return -1;};
    if (++this.requests>32 || this.busy || !this.current() || !Number.isInteger(index) || index<0 || index>=this.runtimeConfig.capabilities.length) return deny();
    const cap=this.runtimeConfig.capabilities[index];
    if (!this.allowed(cap)) return deny();
    this.busy=true;
    let decision: BrokerActivity["decision"]="denied";
    let grant: string | undefined;
    const controller=new AbortController();
    const signal=AbortSignal.any([this.signal,controller.signal]);
    const db=this.state.database;
    const guard=()=>{
      if (!this.current() || (grant && persistentGrant(db,this.options.skillId,this.generation,index)!==grant)) controller.abort();
    };
    const check=setInterval(()=>{try{guard();}catch{controller.abort();}},50);
    check.unref();
    try {
      grant=persistentGrant(db,this.options.skillId,this.generation,index);
      if (grant) decision="granted";
      else {
        const url=new URL(cap.url);
        const request:PermissionRequest={skillId:this.options.skillId,digest:this.options.digest,configHash:this.configHash,operation:cap.operation,
          resource:url.pathname,destination:url.origin,method:cap.method,credential:cap.credential || null,reason:cap.reason};
        this.event(index,"denied","requested");
        // A pending prompt must keep the local process alive until denial or input.
        const timeout=setTimeout(()=>controller.abort(),this.promptTimeoutMs);
        let choice:PermissionDecision;
        try { choice=await abortable(this.options.prompt(request,signal),signal); }
        catch { return deny(); }
        finally { clearTimeout(timeout); }
        guard();
        if (signal.aborted || (choice!=="once" && choice!=="always")) return deny();
        decision=choice;
        if (choice==="always") {
          db.exec("BEGIN IMMEDIATE");
          try {
            if (!this.current()) throw new Error("Approval changed.");
            grant=addGrant(db,this.options.skillId,this.generation,this.options.digest,this.configHash,index,cap);
            db.exec("COMMIT");
          } catch {
            db.exec("ROLLBACK");
            return deny();
          }
        }
      }
      guard();
      if (signal.aborted) return deny();
      const value=cap.credential ? process.env[cap.credential] : undefined;
      if (cap.credential && (!value || !/^[\x21-\x7e]{1,2048}$/.test(value))) return deny();
      const response=await abortable(this.send(cap,value,signal),signal);
      guard();
      if (signal.aborted || !Number.isInteger(response) || response<200 || response>599 || (response>=300 && response<400)) {
        this.event(index,decision,"failed"); return -1;
      }
      this.event(index,decision,"completed",response);
      return response;
    } catch { this.event(index,decision,"failed"); return -1; }
    finally { clearInterval(check); controller.abort(); this.busy=false; }
  }

  close() {
    if (this.closed) return;
    this.closed=true;
    this.controller.abort();
    this.state.database.close();
  }
}
