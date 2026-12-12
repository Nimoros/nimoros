import { hasPartialCoverage } from "./evaluation";
import type { Report, Severity } from "./model";
import { severityOf } from "./report-summary";
import { isDemoReport } from "./workspace";

export type SkillRisk = Severity | "none" | "unknown";
const rank = { high: 5, medium: 4, low: 3, info: 2, none: 1, unknown: 0 };

function skillRisk(report: Report, partial: boolean): SkillRisk {
  let highest: SkillRisk = "none";
  for (const finding of report.findings) {
    const severity = severityOf(finding);
    if (rank[severity] > rank[highest]) highest = severity;
  }
  // Retain meaningful evidence of risk, but never infer low risk from missing checks.
  if (highest === "high" || highest === "medium") return highest;
  if (partial || !report.policy || report.findings.some(f => f.status === "unconfigured")) return "unknown";
  return highest;
}

export function recentSkillRows(reports: readonly Report[], query: string, risk: string, sort: string) {
  const search = query.trim().toLowerCase();
  const rows = reports.filter(report => !isDemoReport(report) && (!search ||
    [report.name, report.scope, report.version, report.source, report.revision].some(value => value?.toLowerCase().includes(search))
  )).map(report => {
    const partial = hasPartialCoverage(report);
    return { report, partial, risk: skillRisk(report, partial) };
  }).filter(row => !risk || row.risk === risk);

  return rows.sort((a, b) => {
    const newest = Date.parse(b.report.createdAt) - Date.parse(a.report.createdAt);
    if (sort === "risk") return rank[b.risk] - rank[a.risk] || newest;
    if (sort === "name") return a.report.name.localeCompare(b.report.name) || newest;
    return sort === "oldest" ? -newest : newest;
  });
}

export function nextInspection(report: Report) {
  if (report.provenance === "repository") {
    const query = new URLSearchParams({
      repository: report.source, ref: report.requestedRef ?? report.revision ?? "", scope: report.scope ?? "",
    });
    return { label: "Rescan", href: "/app/inspect?" + query };
  }
  const source = report.importedFrom?.provenance ?? report.provenance;
  if (source === "zip") return { label: "Upload ZIP", href: "/analyze" };
  if (source === "local") return { label: "CLI guide", href: "/app/inspect?mode=cli" };
  return { label: "Import report", href: "/app/inspect?mode=local" };
}
