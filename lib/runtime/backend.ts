import { Worker } from "node:worker_threads";
import { admitWasm, WasmRuntimeError, wasmLimits, type WasmErrorCode } from "./backend-validator";
export { WasmRuntimeError, wasmLimits } from "./backend-validator";

export interface IsolatedWasmOptions {
  signal: AbortSignal;
  request: (index: number, runSignal: AbortSignal) => Promise<number>;
  onEvent?: (event: "started" | "stopped") => void;
  fuel?: number;
  timeoutMs?: number;
}
export interface IsolatedWasmResult { value:number; fuelUsed:number }
const errors: Record<WasmErrorCode,string> = {
  disabled:"Local runtime is disabled. Set NIMOROS_RUNTIME_ENABLED=1 to opt in.",
  unavailable:"The isolated WebAssembly backend could not be verified on this host.",
  "invalid-module":"Module failed the restricted NIMOROS WebAssembly ABI checks.",
  "fuel-exhausted":"The module exhausted its execution fuel.",
  "timed-out":"The isolated run exceeded its deadline.",
  stopped:"The isolated run was stopped.",
  trapped:"The WebAssembly module trapped inside its isolated worker.",
  "broker-limit":"The run exceeded the maximum number of broker requests.",
  "broker-denied":"The broker denied the request.",
};
function fault(code: WasmErrorCode) { return new WasmRuntimeError(code,errors[code]); }

function platform() {
  if (process.env.NIMOROS_RUNTIME_ENABLED !== "1") throw fault("disabled");
  const [major,minor] = process.versions.node.split(".").map(Number);
  if (!["linux","darwin"].includes(process.platform) || major < 22 || (major === 22 && minor < 13) ||
    typeof WebAssembly !== "object" || typeof SharedArrayBuffer !== "function" || typeof Atomics.wait !== "function") throw fault("unavailable");
}

// Both handle creation and Wasm compilation happen only via this local entry
// point. The worker receives an approved, instrumented byte array and integers.
async function execute(bytes:Uint8Array, options:IsolatedWasmOptions, fuel:number, timeoutMs:number) {
  if (options.signal.aborted) throw fault("stopped");
  let worker: Worker;
  try {
    worker = new Worker(new URL("./backend-worker.mjs",import.meta.url), {
      workerData:{ bytes, budget:fuel, requestLimit:wasmLimits.requests, timeoutMs },
      transferList:[bytes.buffer as ArrayBuffer], env:{}, execArgv:[], stdin:false,stdout:true,stderr:true,
      resourceLimits:{ maxOldGenerationSizeMb:48, maxYoungGenerationSizeMb:8, codeRangeSizeMb:16, stackSizeMb:2 },
    });
  } catch { throw fault("unavailable"); }
  return new Promise<IsolatedWasmResult>((resolve,reject) => {
    let closing=false, calls=0;
    const brokerLifetime = new AbortController();
    const deadline=setTimeout(() => end(undefined,fault("timed-out")),timeoutMs);
    const abort=() => end(undefined,fault("stopped"));
    const end=(result?:IsolatedWasmResult,error?:WasmRuntimeError) => {
      if (closing) return;
      closing=true;
      brokerLifetime.abort();
      clearTimeout(deadline);
      options.signal.removeEventListener("abort",abort);
      // Callers get completion only after the worker has stopped. No stage of
      // timeout/error cleanup switches to a host process or retries user code.
      void worker.terminate().then(() => {
        try { options.onEvent?.("stopped"); } catch { reject(fault("unavailable")); return; }
        if (error) reject(error); else resolve(result!);
      },() => reject(fault("unavailable")));
    };
    worker.on("error",() => end(undefined,fault("unavailable")));
    worker.on("exit",() => { if (!closing) end(undefined,fault("unavailable")); });
    worker.on("message",(msg: {type:string;value:number;fuelUsed:number;code:string;index:number;mailbox:unknown}) => {
      if (closing) return;
      if (msg.type==="started") {
        try { options.onEvent?.("started"); } catch { end(undefined,fault("unavailable")); }
      } else if (msg.type==="done" && Number.isInteger(msg.value) && Number.isInteger(msg.fuelUsed) && msg.fuelUsed>=0 && msg.fuelUsed<=fuel) {
        end({value:msg.value,fuelUsed:msg.fuelUsed});
      } else if (msg.type==="error") {
        end(undefined,fault(Object.hasOwn(errors,msg.code) ? msg.code as WasmErrorCode : "trapped"));
      } else if (msg.type==="request" && ++calls<=wasmLimits.requests && Number.isInteger(msg.index) && msg.index>=-1 && msg.index<=255 &&
        msg.mailbox instanceof SharedArrayBuffer && msg.mailbox.byteLength===8) {
        const words=new Int32Array(msg.mailbox);
        void Promise.resolve().then(()=>closing ? -1 : options.request(msg.index, brokerLifetime.signal)).then(value => {
          if (closing) return;
          Atomics.store(words,1,msg.index >= 0 && Number.isInteger(value) && value>=-1 && value<=2147483647 ? value : -1);
          Atomics.store(words,0,1); Atomics.notify(words,0,1);
        },() => {
          if (closing) return;
          Atomics.store(words,1,-1); Atomics.store(words,0,1); Atomics.notify(words,0,1);
        });
      } else end(undefined,fault("unavailable"));
    });
    options.signal.addEventListener("abort",abort,{once:true});
    if (options.signal.aborted) abort();
  });
}

// These immutable first-party probes never read a skill from disk. All four
// enforceable boundaries are exercised on the actual host before admission.
const testDeclarations = "0061736d01000000010d0360000060017f017f6000017f022202076e696d6f726f73046675656c0000076e696d6f726f730772657175657374000103020102";
const testExport = "0707010372756e0002";
let check: Promise<void> | undefined;
export async function verifyWasmBackend() {
  platform();
  check ??= (async () => {
    const options: IsolatedWasmOptions = { signal:new AbortController().signal, request:async () => -1 };
    const probe = (body: string, fuel: number, host = options, memory = "") =>
      execute(admitWasm(Buffer.from(testDeclarations + memory + testExport + body, "hex")), host, fuel, 3000);
    const requestBody = "0a08010600410010010b";
    try {
      const verdict = await probe("0a0601040041070b", 8);
      if (verdict.value !== 7 || verdict.fuelUsed !== 2) throw fault("unavailable");
      const scratch = await probe("0a08010600410140000b", 8, options, "050401010101");
      if (scratch.value !== -1 || (await probe(requestBody, 8)).value !== -1) throw fault("unavailable");
      let exhausted = false;
      try { await probe("0a0b01090003400c000b41000b", 8); }
      catch (error) { exhausted = error instanceof WasmRuntimeError && error.code === "fuel-exhausted"; }
      if (!exhausted) throw fault("unavailable");
      const stop = new AbortController();
      let released = false;
      try {
        await probe(requestBody, 8, { signal:stop.signal, request:(_index, lifetime) => new Promise<number>(resolve => {
          lifetime.addEventListener("abort", () => { released = true; resolve(-1); }, { once:true });
          stop.abort();
        }) });
      } catch (error) { if (released && error instanceof WasmRuntimeError && error.code === "stopped") return; }
    } catch { throw fault("unavailable"); }
    throw fault("unavailable");
  })();
  try { await check; } catch (error) { check=undefined; throw error; }
}

let active=false;
export async function runIsolatedWasm(input:Uint8Array, options:IsolatedWasmOptions):Promise<IsolatedWasmResult> {
  platform();
  if (options.signal.aborted) throw fault("stopped");
  const fuel=options.fuel ?? wasmLimits.fuel, timeout=options.timeoutMs ?? wasmLimits.timeoutMs;
  if (!Number.isSafeInteger(fuel) || fuel<1 || fuel>wasmLimits.fuel || !Number.isSafeInteger(timeout) || timeout<1 || timeout>wasmLimits.timeoutMs) {
    throw new WasmRuntimeError("invalid-module","Choose limits within the supported runtime profile.");
  }
  if (active) throw new WasmRuntimeError("unavailable","Finish or stop the active local run first.");
  active=true;
  try {
    // Take a private, bounded copy before yielding. A caller cannot swap in
    // different bytes while host verification is running.
    const bytes=admitWasm(input);
    await verifyWasmBackend();
    return await execute(bytes,options,fuel,timeout);
  } finally { active=false; }
}
