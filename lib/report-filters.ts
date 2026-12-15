import { hasPartialCoverage, policyResult } from "./evaluation";
import { reviewClosed, severityOf } from "./report-summary";
import type { reviewState } from "./store";
import { isDemoReport } from "./workspace";

type ReportState = Pick<ReturnType<typeof reviewState.getSnapshot>, "workspace" | "temporary" | "localDecisions" | "localFindingDecisions">;
type Filters = Partial<Record<"source" | "severity" | "policy" | "coverage" | "review" | "project" | "date" | "search" | "sort", string>>;

export function matchingReports(state: ReportState, filters: Filters) {
  const { source, severity, policy, coverage, review, project, date, search = "", sort } = filters;
  const { workspace, temporary, localDecisions, localFindingDecisions } = state;
  const preview = source === "preview";
  const reports = preview ? temporary.filter(report => report.id.startsWith("preview-")) : workspace.reports;
  const decisions = preview ? localDecisions : workspace.decisions;
  const findingDecisions = preview ? localFindingDecisions : workspace.findingDecisions;
  // The table displays local dates. A bare ISO date would be parsed as midnight UTC.
  const since = date ? Date.parse(date + "T00:00:00") : NaN;
  return reports.filter(report => {
    if (Number.isFinite(since) && Date.parse(report.createdAt) < since) return false;
    if (review) {
      const reviewed = reviewClosed(decisions[report.id]) || (report.findings.length > 0 &&
        report.findings.every(finding => finding.status === "match" || reviewClosed(findingDecisions[report.id]?.[finding.id])));
      if ((review === "reviewed") !== reviewed) return false;
    }
    const matches = [report.name, report.version, report.source, report.id, report.revision].some(value => value?.toLowerCase().includes(search));
    return matches && (source === "archive" ? isDemoReport(report) : !isDemoReport(report)) &&
      (!source || source === "archive" || preview || report.provenance === source ||
        ((source === "local" || source === "zip") && report.importedFrom?.provenance === source)) &&
      (!severity || report.findings.some(finding => severityOf(finding) === severity)) && (!policy || policyResult(report) === policy) &&
      (!coverage || (coverage === "partial") === hasPartialCoverage(report)) && (!project || project === report.projectId);
  }).sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "oldest" ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt));
}
