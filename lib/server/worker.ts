import { resolve } from "node:path";
import { Worker, type WorkerOptions } from "node:worker_threads";
import type { SourceFiles } from "../analysis/source";
import { WorkspaceError } from "./http";
import type { RepositoryScan } from "./scan";

export function runInspectionWorker(source: SourceFiles, signal: AbortSignal) {
  return analyzeInWorker(source, signal, options => new Worker(resolve("lib/server/inspection-worker.mjs"), options));
}

export function analyzeInWorker(source: SourceFiles, signal: AbortSignal, createWorker: (options: WorkerOptions) => Worker): Promise<RepositoryScan> {
  return new Promise((resolveScan, reject) => {
    signal.throwIfAborted();
    const { files, unsupportedFiles, limits, manifest, skill, documents, packageMetadata, scope, excludedFiles } = source;
    const worker = createWorker({
      workerData: { files, unsupportedFiles, limits, manifest, skill, documents, packageMetadata, scope, excludedFiles },
      resourceLimits: { maxOldGenerationSizeMb: 256, stackSizeMb: 4 },
      env: {},
      execArgv: [],
    });
    function finish() {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      void worker.terminate();
    }
    function abort() {
      finish();
      reject(new WorkspaceError("The inspection was cancelled.", 409));
    }
    const timeout = setTimeout(() => {
      finish();
      reject(new WorkspaceError("Source analysis exceeded its time limit.", 504));
    }, 15000);
    signal.addEventListener("abort", abort, { once: true });
    worker.once("message", (scan: RepositoryScan) => { finish(); resolveScan(scan); });
    worker.once("error", () => {
      finish();
      reject(new WorkspaceError("The analysis worker could not finish this snapshot.", 422));
    });
    worker.once("exit", () => {
      finish();
      reject(new WorkspaceError("The analysis worker ended before returning a report.", 422));
    });
    if (signal.aborted) abort();
  });
}
