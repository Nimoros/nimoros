import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readLocalSource } from "../analysis/local";
import { inspectionReport } from "../analysis/report";
import type { Report } from "../model";
import { parsePolicy } from "../validation";
import { initialPolicy } from "../workspace";
import { runInspectionWorker } from "./worker";

const examples = [
  { id: "market-reader-v1", project: "market-reader", label: "Market Reader", version: "1.0", dir: "market-reader/v1" },
  { id: "market-reader-v11", project: "market-reader", label: "Market Reader", version: "1.1", dir: "market-reader/v1.1" },
  { id: "dynamic-connector", project: "dynamic-connector", label: "Dynamic Connector", version: "1.0", dir: "dynamic-connector" },
  { id: "wallet-review", project: "wallet-review", label: "Wallet Review", version: "1.0", dir: "wallet-review" },
];
const cached = new Map<string, Promise<Report[]>>();

export function sampleReports(project: string) {
  const selected = examples.filter(item => item.project === project);
  if (!selected.length) return Promise.resolve([]);
  const existing = cached.get(project);
  if (existing) return existing;
  const work = Promise.all(selected.map(async (item) => {
    const source = readLocalSource(resolve("samples", item.dir));
    const scan = await runInspectionWorker(source, new AbortController().signal);
    const policy = project === "market-reader" ? parsePolicy(readFileSync(resolve("samples/market-reader/policy.json"), "utf8"))
      : project === "wallet-review" ? { ...initialPolicy, operations: { ...initialPolicy.operations, transaction: "deny" as const } } : initialPolicy;
    return inspectionReport({ id: "sample-" + item.id, projectId: "sample-" + project, name: item.label,
      version: item.version, source: "sample:" + project, provenance: "sample",
      digest: createHash("sha256").update(JSON.stringify(source)).digest("hex") }, scan, policy);
  })).catch(error => { cached.delete(project); throw error; });
  cached.set(project, work);
  return work;
}
