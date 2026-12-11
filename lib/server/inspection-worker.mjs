import { parentPort, workerData } from "node:worker_threads";
import { createJiti } from "jiti";

Object.defineProperty(globalThis, "fetch", {
  value: () => Promise.reject(new Error("Network requests belong to the source acquisition service.")),
  writable: false, configurable: false,
});
const load = createJiti(import.meta.url, { fsCache: false });
const { scanRepository } = await load.import("./scan.ts");
parentPort.postMessage(scanRepository(workerData));
