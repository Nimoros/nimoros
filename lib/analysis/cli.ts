import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import { compareReports, hasPartialCoverage } from "../evaluation";
import { exportJson, exportMarkdown } from "../export";
import { parsePolicy, parseReport } from "../validation";
import { readLocalSource } from "./local";
import { engineHashKey } from "./engine";
import { inspectionEngine, inspectionReport, inspectionRuleset } from "./report";
import { analyzeInWorker } from "../server/worker";

import { ciHelp } from "./ci";
import { installedCommands, installedHelp } from "../installed/commands";

const help = `NIMOROS · Access made clear.

  npm run nimoros -- inspect <file-or-directory> [--project name] [--policy file.json] [--out report.json] [--format json|markdown]
  npm run nimoros -- compare <before.json> <after.json> [--out changes.json]
  npm run nimoros -- check <file-or-directory> --policy file.json

Scan a local project across programming languages and print a redacted report with per-language coverage.
check exits 2 for policy violations, 3 for findings requiring review or partial coverage, and 1 for errors.
${installedHelp}
  ${ciHelp}
  npm run nimoros -- runtime --help   Local opt-in WebAssembly runtime, permissions and audit
`;

export async function run(args: string[], workerEntry: URL) {
  if (args[0] === "runtime") return (await import("../runtime/cli")).runRuntime(args.slice(1));
  if (args[0] === "ci") return (await import("./ci")).runCi(args.slice(1), workerEntry);
  if (installedCommands.has(args[0])) {
    const { runInstalled } = await import("../installed/cli");
    try { return await runInstalled(args, workerEntry); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code && !(error instanceof TypeError)) throw new Error("The local operation could not complete. Check file accessibility and available storage.");
      throw error;
    }
  }
  const { positionals, values } = parseArgs({
    args, allowPositionals: true, options: {
      policy: { type: "string" }, out: { type: "string" }, format: { type: "string" },
      project: { type: "string" }, help: { type: "boolean", short: "h" },
    },
  });
  const [command, source, after] = positionals;
  if (values.help || !command || command === "help") { process.stdout.write(help); return 0; }
  function output(text: string) {
    if (values.out) writeFileSync(values.out, text, { mode: 0o600, flag: "wx" });
    else process.stdout.write(text + (text.endsWith("\n") ? "" : "\n"));
  }
  if (command === "compare" && source && after && positionals.length === 3) {
    const beforeReport = parseReport(readFileSync(source, "utf8")).report;
    const afterReport = parseReport(readFileSync(after, "utf8")).report;
    output(JSON.stringify(compareReports(beforeReport, afterReport), null, 2));
    return 0;
  }
  if ((command !== "inspect" && command !== "check") || !source || positionals.length !== 2) {
    throw new Error("Use inspect, compare, or check. Run with --help for usage.");
  }
  if (values.format && values.format !== "json" && values.format !== "markdown") throw new Error("Choose json or markdown output.");
  if (command === "check" && !values.policy) throw new Error("Select a policy with --policy before running check.");
  const policy = values.policy ? parsePolicy(readFileSync(values.policy, "utf8")) : null;
  const inventory = readLocalSource(source);
  const digest = createHash("sha256").update(JSON.stringify(inventory)).digest("hex");
  const name = values.project?.trim() || basename(resolve(source));
  if (!name || name.length > 100) throw new Error("Enter a project name of up to 100 characters.");
  const projectId = "local-" + createHash("sha256").update(name).digest("hex").slice(0, 20);
  const identity = createHash("sha256").update(JSON.stringify([projectId, digest, policy, engineHashKey(inspectionEngine), inspectionRuleset])).digest("hex").slice(0, 32);
  const scan = await analyzeInWorker(inventory, new AbortController().signal, options => new Worker(workerEntry, options));
  const report = inspectionReport({ id: "report-" + identity, projectId, name, source: "local:" + name,
    version: "Snapshot " + digest.slice(0, 12), provenance: "local", digest }, scan, policy);
  const markdown = values.format === "markdown" || (!values.format && values.out?.endsWith(".md"));
  output(markdown ? exportMarkdown(report) : exportJson(report));
  if (command === "inspect") return 0;
  if (report.findings.some(item => item.status === "violation")) return 2;
  if (report.findings.some(item => item.status === "review") || hasPartialCoverage(report)) return 3;
  return 0;
}
