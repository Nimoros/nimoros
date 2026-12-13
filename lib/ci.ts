import { createHash } from "node:crypto";
import { coverageCounts, coverageLabel, hasPartialCoverage } from "./evaluation";
import { operationLabels, type Finding, type Report } from "./model";
import { safeSourcePath } from "./analysis/source";

export interface CiThresholds { failOnReview?: boolean; failOnPartial?: boolean }
export interface CiAnnotation {
  path: string;
  start_line: number;
  end_line: number;
  annotation_level: "notice" | "warning" | "failure";
  message: string;
  title: string;
}
export interface CiResult {
  outcome: "allowed" | "needs-review" | "denied" | "incomplete" | "technical-failure";
  conclusion: "success" | "neutral" | "failure" | "action_required";
  summary: string;
  annotations: CiAnnotation[];
  introduced: string[];
  existing: string[];
  coveragePartial: boolean;
}

export function failedCi(): CiResult {
  return { outcome: "technical-failure", conclusion: "failure", summary: "The inspection could not complete. Check the trusted configuration, source snapshot and scanner logs.",
    annotations: [], introduced: [], existing: [], coveragePartial: true };
}

export function addedLinesFromPatch(patch: string) {
  const lines: number[] = [];
  if (patch.length > 512 * 1024) return lines;
  let cursor = 0;
  for (const row of patch.split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
    if (hunk) { cursor = Number(hunk[1]); continue; }
    if (!cursor) continue;
    if (row.startsWith("+")) { if (lines.length < 20000) lines.push(cursor); cursor++; }
    else if (row.startsWith(" ")) cursor++;
    else if (!row.startsWith("-") && !row.startsWith("\\")) cursor = 0;
  }
  return lines;
}

function relativePath(report: Report, file: string) {
  // GitHub archives already store repository-relative paths; the local inspector receives the scoped directory as its root.
  const path = report.scope && report.provenance === "local" ? report.scope + "/" + file : file;
  const sensitive = /(?:gh[pousr]_|github_pat_|sk-(?:proj-)?[a-z0-9]{12}|AKIA[A-Z0-9]{16}|xox[baprs]-|-----BEGIN)/i;
  return safeSourcePath(path) && !/^[a-z]:|[\u0080-\u009f]/i.test(path) && !sensitive.test(path) ? path : undefined;
}
function fingerprint(finding: Finding) {
  return finding.fingerprint || createHash("sha256").update(JSON.stringify([finding.file, finding.ruleId, finding.operation,
    finding.api, finding.destination, finding.credential, finding.placement, finding.headerName, finding.method])).digest("hex");
}
function description(finding: Finding) {
  const status = { violation: "Denied by the selected policy", review: "Requires review", match: "Allowed within evaluated scope", unconfigured: "Policy not configured" }[finding.status];
  return operationLabels[finding.operation] + ". " + status + ".";
}

export function evaluateCi(report: Report, before?: Report, thresholds: CiThresholds = {}, changedLines?: Record<string, number[]>): CiResult {
  if (report.execution !== "completed" || before && before.execution !== "completed") return failedCi();
  const earlier = new Map<string, number>();
  for (const finding of before?.findings ?? []) {
    const identity = fingerprint(finding);
    earlier.set(identity, (earlier.get(identity) || 0) + 1);
  }
  const introduced: string[] = [], existing: string[] = [], annotations: CiAnnotation[] = [];
  for (const finding of report.findings) {
    const identity = fingerprint(finding);
    const prior = earlier.get(identity) || 0;
    if (prior) { earlier.set(identity, prior - 1); existing.push(finding.id); }
    else introduced.push(finding.id);
    const path = relativePath(report, finding.file);
    if (annotations.length >= 50 || !path || !changedLines || !Object.hasOwn(changedLines, path) || finding.status === "match") continue;
    const affected = changedLines[path].find(line => line >= finding.line && line <= (finding.endLine || finding.line));
    if (!affected || !Number.isSafeInteger(affected) || affected < 1) continue;
    annotations.push({ path, start_line: affected, end_line: affected, title: prior ? "Existing access" : "New access",
      annotation_level: finding.status === "violation" ? "failure" : "warning", message: description(finding) });
  }
  const coveragePartial = hasPartialCoverage(report);
  const denied = report.findings.filter(f => f.status === "violation").length;
  const review = report.findings.filter(f => f.status === "review").length;
  const outcome = denied ? "denied" : coveragePartial ? "incomplete" : !report.policy || review ? "needs-review" : "allowed";
  const reviewBlocks = (review > 0 || !report.policy) && thresholds.failOnReview !== false;
  const partialBlocks = coveragePartial && thresholds.failOnPartial !== false;
  const conclusion = denied || reviewBlocks || partialBlocks ? "failure" : outcome === "allowed" ? "success" : "neutral";
  const summary = [`Policy: ${denied} denied, ${review} require review${report.policy ? "." : " (no policy selected)."}`,
    `Access observations: ${introduced.length} new, ${existing.length} pre-existing.`,
    coverageLabel(report) + ". " + coverageCounts(report) + "."].join(" ");
  return { outcome, conclusion, summary, annotations, introduced, existing, coveragePartial };
}

export function ciSarif(report: Report | undefined, result: CiResult, headSha?: string) {
  const introduced = new Set(result.introduced);
  const findings = report?.findings.filter(f => f.status !== "match") ?? [];
  const ruleId = (f: Finding) => "nimoros/" + f.operation + "/" + f.status;
  const rules = [...new Map(findings.map(f => [ruleId(f), { id: ruleId(f), shortDescription: { text: operationLabels[f.operation] } }])).values()];
  const results = findings.map(f => {
    const path = relativePath(report!, f.file);
    return {
      ruleId: ruleId(f), level: f.status === "violation" ? "error" : "warning", message: { text: description(f) },
      baselineState: introduced.has(f.id) ? "new" : "unchanged",
      partialFingerprints: { "nimoros/access/v1": fingerprint(f) },
      ...(path && { locations: [{ physicalLocation: {
        artifactLocation: { uri: path.split("/").map(encodeURIComponent).join("/") },
        region: { startLine: f.line, endLine: Math.max(f.line, f.endLine || f.line) },
      } }] }),
    };
  });
  return { $schema: "https://json.schemastore.org/sarif-2.1.0.json", version: "2.1.0", runs: [{
    tool: { driver: { name: "NIMOROS", version: report?.engine || "unknown", rules } },
    ...(headSha && /^[a-f\d]{40}$/.test(headSha) && { properties: { headSha } }),
    invocations: [{ executionSuccessful: result.outcome !== "technical-failure", ...(result.outcome === "technical-failure" && {
      toolExecutionNotifications: [{ level: "error", message: { text: result.summary } }] }) }], results,
  }] };
}
