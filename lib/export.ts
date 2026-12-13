import { capabilityAssessments } from "./capabilities";
import { brand } from "./brand";
import { coverageCounts, coverageLabel, hasPartialCoverage, policyResult } from "./evaluation";
import type { Decision, Report } from "./model";
import { languageCoverage, provenanceLabel } from "./report-summary";

export function exportJson(report: Report, decision: Decision | null = null, findingDecisions?: Record<string, Decision>): string {
  return JSON.stringify({ ...report, decision, findingDecisions }, null, 2);
}

function escapeText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replace(/[\\`*_{}\[\]()#+!|~.-]/g, "\\$&").replace(/[\r\n]+/g, " ");
}

function codeBlock(value: string) {
  const run = Math.max(2, ...(value.match(/`+/g) ?? []).map(group => group.length));
  const fence = "`".repeat(run + 1);
  return `${fence}\n${value}\n${fence}`;
}

export function exportMarkdown(report: Report, decision: Decision | null = null, findingDecisions?: Record<string, Decision>): string {
  const p = report.policy;
  const meta = (label: string, value: string) => `- **${label}** ${escapeText(value)}`;
  const list = (items: string[]) => items.length ? items.map(escapeText).join(", ") : "None";
  const lines = [
    `# ${brand.name} · ${escapeText(report.name)} · ${escapeText(report.version)}`, "",
    meta("Provenance", provenanceLabel(report)),
    meta("Report", report.id), meta("Project", report.projectId), meta("Source", report.source),
    ...(report.revision ? [meta("Commit", report.revision)] : []),
    ...(report.requestedRef !== undefined ? [meta("Requested ref", report.requestedRef || "Default branch")] : []),
    ...(report.scope ? [meta("Scope", report.scope)] : []),
    ...(report.digest ? [meta("Snapshot digest", report.digest)] : []),
    meta("Recorded", report.createdAt),
    meta("Execution", report.execution), meta("Policy result", policyResult(report)),
    meta("Coverage", coverageLabel(report) + " · " + coverageCounts(report)), meta("Engine", report.engine), meta("Ruleset", report.ruleset),
    "", "## Author declaration", "", report.declaration === null ? "Unavailable" : list(report.declaration),
    "", "## Selected policy", "", p ? `${escapeText(p.name)} v${p.version}` : "Not configured",
  ];
  if (report.importedFrom) lines.splice(4, 0, meta("Original report", report.importedFrom.reportId), meta("Original project", report.importedFrom.projectId));
  if (p) {
    lines.push("", meta("External API", p.operations.external_api), meta("Transactions", p.operations.transaction), meta("Unresolved destinations", p.unresolved));
    p.credentials.forEach(c => lines.push(meta("Credential mapping", `${c.reference} → ${c.origins.join(", ")} · ${c.placements.join(", ")}`)));
  }
  lines.push("", "## Declared vs. detected", "");
  const assessments = capabilityAssessments(report, hasPartialCoverage(report));
  if (!assessments.length) lines.push("Unknown. No comparable declarations or observations were recorded.");
  for (const item of assessments) {
    lines.push(meta(item.status, item.label + " · " + item.reason));
    for (const declaration of item.declarations) lines.push(meta("Declaration", declaration.file + ":" + declaration.line));
    if (item.findings.length) lines.push(meta("Evidence IDs", item.findings.map(f => f.id).join(", ")));
  }
  for (const statement of report.authorStatements ?? []) {
    if (statement.toolPreapproval) lines.push(meta("Tool pre-approval", statement.toolPreapproval.join(", ") + " · " + statement.file + ":" + statement.line));
  }
  lines.push("", "## Evidence", "");
  if (!report.findings.length) lines.push("No observations included.");
  for (const f of report.findings) {
    lines.push(`### ${escapeText(f.title)}`, "", meta("Observation", f.id), meta("Status", f.status), meta("Operation", f.operation),
      meta("Rule", f.ruleId ? `${f.ruleId} v${f.ruleVersion} · ${f.rule}` : f.rule), meta("Impact", f.impact), meta("Confidence", f.confidence),
      meta("Severity", f.severity ?? "Unspecified"), meta("Source", `${f.file}:${f.line}${f.endLine && f.endLine > f.line ? "–" + f.endLine : ""}`),
      meta("Destination", f.destination ?? (f.operation === "external_api" ? "Unknown" : "Unspecified")),
      meta("Credential", f.credential ?? "None observed"), meta("Request placement", f.placement ?? "Unspecified"),
      ...(f.credentialSource ? [meta("Credential read", `${f.credentialSource.provider} · ${f.credentialSource.file}:${f.credentialSource.line}`)] : []),
      ...(f.method ? [meta("Request method", f.method)] : []),
      ...(f.headerName ? [meta("Header", f.headerName)] : []),
      ...(f.endpoint ? [meta("Endpoint shape", f.endpoint.path)] : []),
      ...(f.instructionChain ? [meta("Inferred instruction reference chain", f.instructionChain.join(" → "))] : []),
      meta("Policy reference", f.policyReference),
      ...(f.reviewAction ? [meta("Review action", f.reviewAction)] : []),
      ...(findingDecisions?.[f.id] ? [meta("Reviewer decision", findingDecisions[f.id].action + " · " + findingDecisions[f.id].reason)] : []),
      "", codeBlock(f.code), "");
  }
  lines.push("## Coverage", "");
  const coverage = report.coverage;
  const rows: [string, string[]][] = [
    ["Analyzed files", coverage.analyzedFiles], ["Unsupported files", coverage.unsupportedFiles], ["Excluded files", coverage.excludedFiles ?? []],
    ["Parse failures", coverage.parseFailures], ["Unresolved destinations", coverage.unresolvedDestinations], ["Limits", coverage.limits],
  ];
  if (coverage.languages?.length) rows.unshift(["Languages checked", languageCoverage(report)]);
  rows.forEach(([label, values]) => lines.push(`- **${label}** ${list(values)}`));
  lines.push("", "## Reviewer decision", "", decision ? `${escapeText(decision.action)} — ${escapeText(decision.reason)}` : "No decision recorded.");
  return lines.join("\n") + "\n";
}
