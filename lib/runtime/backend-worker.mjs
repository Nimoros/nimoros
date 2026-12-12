import { isMainThread, parentPort, workerData } from "node:worker_threads";

if (isMainThread || !parentPort || !workerData || !workerData.bytes) throw new Error("NIMOROS isolated worker required.");

const { bytes, budget, requestLimit, timeoutMs } = workerData;
let remaining = budget, requests = 0;
class RuntimeFault extends Error {}
try {
  const imports = Object.freeze({ nimoros: Object.freeze({
    fuel() {
      if (remaining === 0) throw new RuntimeFault("fuel-exhausted");
      remaining--;
    },
    request(index) {
      if (++requests > requestLimit) throw new RuntimeFault("broker-limit");
      const boundedIndex = Number.isInteger(index) && index >= 0 && index <= 255 ? index : -1;
      // Guest code can access only its private Wasm linear memory. This mailbox
      // belongs exclusively to the trusted host shim and contains two integers.
      const words = new Int32Array(new SharedArrayBuffer(8));
      parentPort.postMessage({ type:"request", index:boundedIndex, mailbox:words.buffer });
      if (Atomics.wait(words,0,0,timeoutMs) === "timed-out") throw new RuntimeFault("timed-out");
      return Atomics.load(words,1);
    },
  }) });
  const compiled = await WebAssembly.compile(bytes);
  const allowed = WebAssembly.Module.imports(compiled);
  if (allowed.length !== 2 || allowed.some((item,i) => item.kind !== "function" || item.module !== "nimoros" || item.name !== ["fuel","request"][i])) throw new RuntimeFault("invalid-module");
  const instance = await WebAssembly.instantiate(compiled,imports);
  parentPort.postMessage({type:"started"});
  const value = instance.exports.run();
  if (!Number.isInteger(value)) throw new RuntimeFault("invalid-module");
  parentPort.postMessage({type:"done",value,fuelUsed:budget-remaining});
} catch (error) {
  const code = error instanceof RuntimeFault ? error.message : error instanceof WebAssembly.CompileError ? "invalid-module" : "trapped";
  parentPort.postMessage({type:"error",code});
} finally {
  // Instance, private memory, byte buffer and mailbox are discarded with the worker.
  parentPort.close();
}
