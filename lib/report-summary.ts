import type { Decision, Finding, Report, Severity, WorkspaceSnapshot } from "./model";
import { latestBaselineComparisons, type AccessChange } from "./baseline-changes";
import { isDemoReport } from "./workspace";

export function severityOf(finding: Finding): Severity {
  return finding.severity ?? (finding.status === "violation" ? "high" : finding.status === "review" ? "medium" : "info");
}

const analysisMethods = { syntax: "Syntax analysis", patterns: "Language-specific patterns", generic: "General patterns" };

export function languageCoverage(report: Report) {
  return (report.coverage.languages ?? []).map(({ name, files, method }) =>
    `${name} · ${files} ${files === 1 ? "file" : "files"} · ${analysisMethods[method]}`);
}

export function provenanceLabel(report: Report) {
  if (isDemoReport(report)) return report.provenance === "sample" ? "Source sample" : "Historical sample";
  if (report.provenance === "repository") return "GitHub inspection";
  if (report.provenance === "zip" || report.importedFrom?.provenance === "zip") return "ZIP inspection";
  if (report.provenance === "local" || report.importedFrom?.provenance === "local") return "Local CLI report";
  return "Imported report";
}

export function reviewClosed(decision: Decision | null | undefined, now = Date.now()) {
  return decision?.action === "acknowledged" || decision?.action === "changes-requested" ||
    (decision?.action === "suppressed" && (!decision.expiresAt || Date.parse(decision.expiresAt) > now));
}

export function accessChangeQueue(workspace: WorkspaceSnapshot, now = Date.now()) {
  const items: { baseline: Report; current: Report; change: AccessChange }[] = [];
  for (const { baseline, current, changes } of latestBaselineComparisons(workspace)) {
    if (reviewClosed(workspace.decisions[current.id], now)) continue;
    for (const change of changes) {
      if (change.after && reviewClosed(workspace.findingDecisions[current.id]?.[change.after.id], now)) continue;
      items.push({ baseline, current, change });
    }
  }
  function priority(change: AccessChange) {
    if (!change.after) return 3;
    if (change.after.status === "violation") return 0;
    return change.after.status === "review" ? 1 : 2;
  }
  return items.sort((a, b) => priority(a.change) - priority(b.change) || Date.parse(b.current.createdAt) - Date.parse(a.current.createdAt));
}

export function workspaceSummary(workspace: WorkspaceSnapshot, now = Date.now()) {
  const reports = workspace.reports.filter(report => !isDemoReport(report));
  const newest = new Map<string, Report>();
  const resolved = new Set<string>();
  for (const report of reports) {
    const scope = JSON.stringify([report.projectId, report.scope ?? "", report.provenance]);
    if (!newest.has(scope)) newest.set(scope, report);
    for (const finding of report.findings) {
      if (finding.fingerprint && reviewClosed(workspace.findingDecisions[report.id]?.[finding.id], now)) {
        resolved.add(JSON.stringify([scope, finding.fingerprint]));
      }
    }
  }
  const open = [...newest.entries()].flatMap(([scope, report]) => {
    if (reviewClosed(workspace.decisions[report.id], now)) return [];
    return report.findings.filter(finding => (finding.status === "violation" || finding.status === "review") &&
      !reviewClosed(workspace.findingDecisions[report.id]?.[finding.id], now) &&
      (!finding.fingerprint || !resolved.has(JSON.stringify([scope, finding.fingerprint])))).map(finding => ({ report, finding }));
  }).sort((a, b) => Number(b.finding.status === "violation") - Number(a.finding.status === "violation"));
  return { reports, newest: [...newest.values()], open };
}
