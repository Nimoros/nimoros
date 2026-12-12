import { lstatSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { captureSkill } from "../installed/manifest";
import { LocalState } from "../installed/local-state";
import { LocalRuntimeAudit } from "./local-audit";
import { parseRuntimeAudit, type RuntimeAuditEvent, type RuntimeAuditRun } from "./audit-format";
import { listRuntimeGrants, readRuntimeConfig, revokeRuntimeGrant, RuntimeBroker, runtimeConfigHash, type PermissionRequest } from "./broker";
import { runIsolatedWasm, verifyWasmBackend, wasmLimits, WasmRuntimeError } from "./backend";

export const runtimeHelp = `NIMOROS local runtime
  runtime status [--json]
  runtime run --path skill-directory --policy trusted-runtime.json --confirm
  runtime stop --id run-id
  runtime permissions [--json]
  runtime revoke --id grant-id
  runtime audit [--json] [--out audit.json]

Runs require NIMOROS_RUNTIME_ENABLED=1, a passing backend self-test, a current
local approval and a module named skill.wasm. Details: docs/runtime.md.`;

function output(value: unknown, file?: string) {
  const text = JSON.stringify(value) + "\n";
  if (file) writeFileSync(file, text, { flag: "wx", mode: 0o600 });
  else process.stdout.write(text);
}

// Trusted configuration may still contain control characters. Terminal output
// never interprets user-supplied escapes or displays credential values.
function term(value: string) {
  return value.replace(/[^ -~]/g, "?").slice(0, 500);
}

async function ask(request: PermissionRequest, signal: AbortSignal, stop: () => void): Promise<"once" | "always" | "deny"> {
  if (!process.stdin.isTTY || !process.stderr.isTTY || signal.aborted) return "deny";
  const terminal = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
  terminal.on("SIGINT", stop);
  const description = [
    "Permission request", "Skill identity  " + term(request.skillId), "Approved digest  " + term(request.digest),
    "Runtime policy digest  " + term(request.configHash), "Operation  " + term(request.operation) + " " + term(request.method),
    "Resource  " + term(request.resource), "Destination  " + term(request.destination),
    "Credential reference  " + term(request.credential ?? "none"), "Reason  " + term(request.reason),
    "Enter once (Allow once), always (Always allow within this scope), or deny (Deny). Default: deny.",
  ].join("\n");
  try {
    const response = (await terminal.question(description + "\n> ", { signal })).trim().toLowerCase();
    return response === "once" || response === "always" ? response : "deny";
  } catch { return "deny"; }
  finally { terminal.close(); }
}

async function execute(root: string, policy: string) {
  if (process.env.NIMOROS_RUNTIME_ENABLED !== "1") throw new Error("Local runtime is disabled. Set NIMOROS_RUNTIME_ENABLED=1 in the invoking shell.");
  if (!lstatSync(root).isDirectory()) throw new Error("Choose an approved skill directory.");
  const directory = realpathSync(root);
  const state = new LocalState(LocalState.directory(), [directory]);
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  let broker: RuntimeBroker | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    const skillId = state.id(directory);
    const approval = state.approval(skillId);
    if (!approval || approval.directory !== directory) throw new Error("Review and approve this exact directory with the local approve command first.");
    const captured = captureSkill(directory);
    if (!captured.digest || captured.digest !== approval.digest) throw new Error("The current bytes differ from the complete local approval. Review the skill again.");
    const entry = captured.files.find(file => file.path === "skill.wasm");
    if (!entry || entry.bytes.length > wasmLimits.moduleBytes) throw new Error("The approved skill must contain a supported skill.wasm within the module size limit.");
    const config = readRuntimeConfig(policy, directory);
    const policyDigest = runtimeConfigHash(config);
    await verifyWasmBackend();
    if (controller.signal.aborted) throw new Error("The run was stopped before entry.");
    const audit = new LocalRuntimeAudit(state.database);
    const id = audit.begin(approval.digest, policyDigest, wasmLimits.timeoutMs);
    process.stderr.write("Local runtime " + id + " · Ctrl+C to stop\n");
    let status: Exclude<RuntimeAuditRun["status"], "running"> = "failed";
    let denied = false;
    let requestFailed = false;
    let requestInFlight: Promise<number> | undefined;
    function record(type: RuntimeAuditEvent["type"], operation: RuntimeAuditEvent["operation"]) {
      audit.event(id, type, operation);
      process.stderr.write("Runtime " + type + " · " + operation + "\n");
    }
    try {
      timer = setInterval(() => {
        try { if (audit.stopRequested(id)) stop(); } catch { stop(); }
      }, 100);
      broker = new RuntimeBroker({
        stateDirectory: state.path, skillRoot: directory, skillId, digest: approval.digest, config,
        signal: controller.signal, prompt: (request, signal) => ask(request, signal, stop),
        onActivity: activity => {
          if (activity.outcome === "requested") record("request", "fetch");
          if (activity.outcome === "denied") { denied = true; record("denied", "fetch"); }
          if (activity.outcome === "completed") record("allowed", "fetch");
          if (activity.outcome === "failed") { requestFailed = true; record("failed", "fetch"); }
        },
      });
      const activeBroker = broker;
      const result = await runIsolatedWasm(entry.bytes, { signal: controller.signal, request: (index, lifetime) => {
        if (lifetime.aborted) stop();
        lifetime.addEventListener("abort", stop, { once: true });
        requestInFlight = activeBroker.request(index).finally(() => lifetime.removeEventListener("abort", stop));
        return requestInFlight;
      },
        onEvent: event => { if (event === "started") record("started", "module"); } });
      status = controller.signal.aborted ? "stopped" : denied ? "denied" : requestFailed ? "failed" : "completed";
      output({ id, status, value: result.value, fuelUsed: result.fuelUsed });
      return status === "denied" ? 2 : status === "stopped" ? 130 : status === "failed" ? 1 : 0;
    } catch (error) {
      if (controller.signal.aborted || (error instanceof WasmRuntimeError && error.code === "stopped")) status = "stopped";
      if (error instanceof WasmRuntimeError && error.code === "timed-out") status = "timed_out";
      if (status === "stopped" || status === "timed_out") {
        output({ id, status });
        return status === "stopped" ? 130 : 124;
      }
      throw error;
    } finally {
      controller.abort();
      if (timer) clearInterval(timer);
      await requestInFlight?.catch(() => undefined);
      broker?.close();
      audit.finish(id, status);
      process.stderr.write("Runtime " + status + " · module\n");
    }
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    state.database.close();
  }
}

export async function runRuntime(args: string[]) {
  const [command, ...rest] = args;
  if (!command || command === "help" || args.includes("--help") || args.includes("-h")) {
    process.stdout.write(runtimeHelp + "\n"); return 0;
  }
  const {values} = parseArgs({ args: rest, options: { path: {type:"string"}, policy: {type:"string"}, confirm: {type:"boolean"},
    id: {type:"string"}, out: {type:"string"}, json: {type:"boolean"} } });
  const usage: Record<string, string[]> = { status:["json"], run:["path","policy","confirm"], stop:["id"], audit:["json","out"], permissions:["json"], revoke:["id"] };
  if (!Object.hasOwn(usage, command) || Object.keys(values).some(key => !usage[command].includes(key))) throw new Error(runtimeHelp);
  if (command === "run") {
    if (!values.path || !values.policy || !values.confirm) throw new Error("Use runtime run --path DIRECTORY --policy TRUSTED_CONFIG --confirm.");
    return execute(resolve(values.path), resolve(values.policy));
  }
  if (command === "status") {
    if (process.env.NIMOROS_RUNTIME_ENABLED !== "1") { output({enabled:false, verified:false, backend:"wasm", status:"disabled"}); return 0; }
    try {
      await verifyWasmBackend();
      output({enabled:true, verified:true, backend:"wasm", limits:wasmLimits}); return 0;
    } catch (error) {
      output({enabled:true, verified:false, backend:"wasm", status:"unavailable", reason: error instanceof WasmRuntimeError ? error.message : "Required backend checks failed."}); return 1;
    }
  }
  const settings = LocalState.directory();
  if (command === "permissions") { output(listRuntimeGrants(settings)); return 0; }
  if (command === "revoke") {
    if (!values.id) throw new Error("Choose a grant with --id.");
    if (!revokeRuntimeGrant(settings,values.id)) throw new Error("No matching local grant.");
    output({revoked:true}); return 0;
  }
  const state = new LocalState(settings, []);
  try {
    const audit = new LocalRuntimeAudit(state.database);
    if (command === "stop") {
      if (!values.id || !audit.stop(values.id)) throw new Error("No matching active run.");
      output({stopRequested:true}); return 0;
    }
    output(parseRuntimeAudit(JSON.stringify(audit.latest())), values.out);
    return 0;
  } finally { state.database.close(); }
}
