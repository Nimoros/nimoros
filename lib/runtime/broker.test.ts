import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, request } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { captureSkill } from "../installed/manifest";
import { LocalState, type LocalApproval } from "../installed/local-state";
import { policyDigest } from "../installed/policy-proof";
import { makeTestWasm } from "./backend-fixtures";
import { runIsolatedWasm } from "./backend";
import { listRuntimeGrants, parseRuntimeConfig, readRuntimeConfig, revokeRuntimeGrant, RuntimeBroker, type BrokerActivity, type BrokerOptions } from "./broker";

const config = {schemaVersion:1,policy:{name:"Test runtime policy",version:1,operations:{external_api:"review",transaction:"deny"},unresolved:"deny",
  credentials:[{reference:"NIMOROS_FIXTURE_KEY",origins:["https://api.example.org"],placements:["authorization"],
    allowedUses:[{origin:"https://api.example.org",placement:"authorization",method:"GET",headerName:"Authorization"}]}]},
  capabilities:[{operation:"external_api",url:"https://api.example.org/status",method:"GET",credential:"NIMOROS_FIXTURE_KEY",reason:"Check status"}]};

function fixture(t:TestContext) {
  const dir=realpathSync(mkdtempSync(join(tmpdir(),"nimoros-runtime-broker-")));
  const root=join(dir,"skill"), stateDirectory=join(dir,"private");
  mkdirSync(root);
  writeFileSync(join(root,"SKILL.md"),"# Synthetic skill\n");
  const state=new LocalState(stateDirectory,[root]);
  function approve(content?:string, fields:Partial<LocalApproval> = {}) {
    if (content) writeFileSync(join(root,"SKILL.md"),content);
    const capture=captureSkill(root);
    const approval:LocalApproval={id:state.id(root),directory:root,digest:capture.digest!,approvedAt:new Date().toISOString(),
      reportId:"report-synthetic",source:null,relativeDirectory:null,revision:null,policyVersion:1,engine:"test",ruleset:"test",
      files:capture.files.map(({path,digest})=>({path,digest})),policy:parseRuntimeConfig(config).policy,...fields};
    state.approve(approval,capture);
    return approval;
  }
  const approval=approve();
  const controller=new AbortController();
  const activity:BrokerActivity[]=[];
  const options:BrokerOptions={stateDirectory,skillRoot:root,skillId:approval.id,digest:approval.digest,
    config:parseRuntimeConfig(config),signal:controller.signal,prompt:async()=>"once",onActivity:e=>activity.push(e)};
  const previous=process.env.NIMOROS_FIXTURE_KEY;
  process.env.NIMOROS_FIXTURE_KEY="dummy-value-only-for-runtime-broker-test";
  t.after(()=>{
    state.database.close();
    if (previous===undefined) delete process.env.NIMOROS_FIXTURE_KEY; else process.env.NIMOROS_FIXTURE_KEY=previous;
    rmSync(dir,{recursive:true,force:true});
  });
  return {options,activity,controller,approve,root,dir};
}

test("broker sends only scoped requests and returns status; one-use, revocation, policy precedence and digest rollback invalidate grants", async t=>{
  const {options,activity,approve}=fixture(t);
  let count=0, prompts=0;
  const fake={send:async(cap:typeof options.config.capabilities[number],credential:string|undefined)=>{
    assert.equal(cap.url,"https://api.example.org/status");assert.equal(credential,"dummy-value-only-for-runtime-broker-test");count++;return 204;
  }};
  let broker=new RuntimeBroker({...options,prompt:async req=>{
    prompts++;assert.equal(req.digest,options.digest);assert.equal(req.destination,"https://api.example.org");assert.equal(req.resource,"/status");
    return prompts===1 ? "once" : "deny";
  }},fake);
  assert.equal(await broker.request(0),204);
  assert.equal(await broker.request(0),-1);
  assert.equal(await broker.request(1),-1);
  assert.equal(count,1);
  assert.equal(prompts,2);
  assert.deepEqual(listRuntimeGrants(options.stateDirectory),[]);
  broker.close();
  broker=new RuntimeBroker({...options,prompt:async()=>"always"},fake);
  assert.equal(await broker.request(0),204);
  const [grant]=listRuntimeGrants(options.stateDirectory);assert.equal(grant.digest,options.digest);
  broker.close();
  broker=new RuntimeBroker({...options,prompt:async()=>"deny"},fake);
  assert.equal(await broker.request(0),204);
  assert.equal(revokeRuntimeGrant(options.stateDirectory,grant.id),true);
  assert.equal(await broker.request(0),-1);
  broker.close();
  broker=new RuntimeBroker({...options,prompt:async()=>"always"},fake);
  assert.equal(await broker.request(0),204);
  approve("# Changed skill\n"); approve("# Synthetic skill\n");
  assert.equal(await broker.request(0),-1);
  assert.deepEqual(listRuntimeGrants(options.stateDirectory),[]);
  broker.close();
  for (const kind of ["operation","credential","method","origin"]) {
    const denied=structuredClone(options.config);
    if (kind==="operation") denied.policy.operations.external_api="deny";
    if (kind==="credential") denied.capabilities[0].credential="UNMAPPED_FIXTURE_KEY";
    if (kind==="method") denied.capabilities[0].method="HEAD";
    if (kind==="origin") denied.capabilities[0].url="https://another.example.org/status";
    broker=new RuntimeBroker({...options,config:denied,prompt:async()=>{assert.fail("policy denial must precede any prompt");}},fake);
    assert.equal(await broker.request(0),-1);
    broker.close();
  }
  assert.doesNotMatch(JSON.stringify(activity),/dummy-value|example.org|Authorization|NIMOROS_FIXTURE_KEY/);
  assert.throws(()=>new RuntimeBroker({...options,digest:"a".repeat(64)},fake),/approval/);
});

test("runtime prompt timeout, stopped runs, changed configuration files and revoked in-flight grants fail closed",async t=>{
  const {options,dir,root,controller}=fixture(t);
  const timeout = new RuntimeBroker({...options,prompt:()=>new Promise(()=>{})},{promptTimeoutMs:20,send:async()=>204});
  assert.equal(await timeout.request(0),-1);timeout.close();
  const filename=join(dir,"trusted.json");writeFileSync(filename,JSON.stringify(config),{mode:0o600});
  const trusted=readRuntimeConfig(filename,root);
  const stale=new RuntimeBroker({...options,config:trusted,prompt:async()=>{
    writeFileSync(filename,JSON.stringify({...config,capabilities:[]}));
    return "always";
  }},{send:async()=>{assert.fail("stale config reached transport");}});
  assert.equal(await stale.request(0),-1);stale.close();
  assert.throws(()=>new RuntimeBroker({...options,config:trusted}),/configuration changed/);
  const stopTest=async(stop:()=>void)=>{
    let started!:()=>void;
    const start=new Promise<void>(resolve=>{started=resolve;});
    let stopped=false;
    const broker=new RuntimeBroker({...options,prompt:async()=>"always"},{send:async(_cap,_value,signal)=>{
      started();return new Promise<number>((_,reject)=>signal.addEventListener("abort",()=>{stopped=true;reject(new Error("closed"));},{once:true}));
    }});
    const result=broker.request(0);await start;stop();assert.equal(await result,-1);assert.ok(stopped);broker.close();
  };
  // The polling assertion waits on an explicit timeout, as a real active network request keeps Node live.
  const watchdog=setTimeout(()=>{},500);
  try { await stopTest(()=>revokeRuntimeGrant(options.stateDirectory,listRuntimeGrants(options.stateDirectory)[0].id)); }
  finally {clearTimeout(watchdog);}
  await stopTest(()=>controller.abort());
  const inside=join(root,"policy.json");writeFileSync(inside,JSON.stringify(config));
  assert.throws(()=>readRuntimeConfig(inside,root),/outside/);
  const link=join(dir,"untrusted-link");symlinkSync(filename,link);assert.throws(()=>readRuntimeConfig(link,root),/outside/);
  chmodSync(filename,0o666);assert.throws(()=>readRuntimeConfig(filename,root),/owner-controlled/);
});

test("runtime config rejects terminal control bytes, unknown operations, embedded query credentials and local destinations",()=>{
  for (const url of ["https://127.0.0.1/path","https://example.org/path?token=example","https://example.org/../secret",
    "https://example.org/%2fpath","https://example.org/path#hash","http://example.org","https://admin@example.org/path"]) {
    assert.throws(()=>parseRuntimeConfig({...config,capabilities:[{...config.capabilities[0],url}]}));
  }
  for (const reason of ["Line\nnext","\x1b[31m allowed","left\u202eright","ghp_"+"a".repeat(32)]) {
    assert.throws(()=>parseRuntimeConfig({...config,capabilities:[{...config.capabilities[0],reason}]}));
  }
  assert.throws(()=>parseRuntimeConfig({...config,capabilities:[{operation:"process_execution"}]}));
});

test("approval-time policy restrictions persist and web attestations require matching reviewed policy bytes",async t=>{
  const {options,approve}=fixture(t);
  const original=structuredClone(options.config.policy);
  original.operations.external_api="deny";
  const send=async()=>{assert.fail("Original policy denial reached transport");};
  approve(undefined,{policy:original});
  let broker=new RuntimeBroker({...options,prompt:async()=>{assert.fail("Blocked original policy reached prompt");}},{send});
  assert.equal(await broker.request(0),-1);
  broker.close();
  const credentialRestriction=structuredClone(options.config.policy);
  credentialRestriction.credentials=[];
  approve(undefined,{policy:credentialRestriction});
  broker=new RuntimeBroker(options,{send});
  assert.equal(await broker.request(0),-1);
  broker.close();
  approve(undefined,{policy:undefined,policyVersion:1});
  assert.throws(()=>new RuntimeBroker(options),/Re-approve/);
  const web={reportId:"reviewed-fixture",reviewedAt:new Date().toISOString(),policyDigest:policyDigest(original)};
  approve(undefined,{policy:undefined,web});
  assert.throws(()=>new RuntimeBroker(options),/same policy/);
  broker=new RuntimeBroker({...options,config:{...options.config,policy:original}},{send});
  assert.equal(await broker.request(0),-1);
  broker.close();
});

// This integration test opens a disposable loopback listener only when explicitly requested.
if (process.env.NIMOROS_TEST_BROKER_LOOPBACK==="1") test("synthetic Wasm receives only HTTP status from an approved controlled fixture",async t=>{
  const {options,root,controller,activity,approve}=fixture(t);
  const wasm=makeTestWasm([0x41,0,0x10,1]);
  writeFileSync(join(root,"skill.wasm"),wasm);
  const approved=approve();
  const seen:{method?:string;path?:string;authorization?:string}[]=[];
  const server=createServer((req,res)=>{
    seen.push({method:req.method,path:req.url,authorization:req.headers.authorization});
    res.writeHead(202,{"X-Private-Fixture":"synthetic-header"});
    res.end("synthetic-private-response");
  });
  server.listen(0,"127.0.0.1");await once(server,"listening");
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const port=(server.address() as AddressInfo).port;
  const broker=new RuntimeBroker({...options,digest:approved.digest},{
    send:(cap,credential,signal)=>new Promise((resolve,reject)=>{
      const req=request({hostname:"127.0.0.1",port,agent:false,path:new URL(cap.url).pathname,method:cap.method,signal,
        headers:{Authorization:"Bearer "+credential}},res=>{res.destroy();resolve(res.statusCode!);});
      req.on("error",reject);req.end();
    }),
  });
  t.after(()=>broker.close());
  const previous=process.env.NIMOROS_RUNTIME_ENABLED;
  process.env.NIMOROS_RUNTIME_ENABLED="1";
  t.after(()=>{if(previous===undefined) delete process.env.NIMOROS_RUNTIME_ENABLED;else process.env.NIMOROS_RUNTIME_ENABLED=previous;});
  const result=await runIsolatedWasm(wasm,{signal:controller.signal,request:index=>broker.request(index)});
  assert.equal(result.value,202);
  assert.deepEqual(seen,[{method:"GET",path:"/status",authorization:"Bearer dummy-value-only-for-runtime-broker-test"}]);
  assert.doesNotMatch(JSON.stringify({result,activity}),/dummy-value|synthetic-private-response|synthetic-header|Authorization|example.org/);
});
