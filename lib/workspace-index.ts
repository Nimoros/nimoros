import type { Report, WorkspaceActivity, WorkspaceSnapshot } from "./model";
import { isDemoReport } from "./workspace";

export const reportPageSize = 20;
export type WorkspaceIndex = {
  scope: string;
  workspace: WorkspaceSnapshot;
  reportKeys: [string, string][];
};

export function isSummary(report: Report) {
  return "summaryOnly" in report && report.summaryOnly === true;
}

// Keep exactly the observation fields used for filtering, baselines, access maps
// and time series. Source excerpts and narratives belong to the detail endpoint.
export function summarizeReport(report: Report): Report & { summaryOnly: true } {
  return {
    ...report, summaryOnly: true, authorStatements: undefined, dependencies: undefined, credentialReferences: undefined,
    findings: report.findings.map(f => ({
      id: f.id, operation: f.operation, status: f.status, file: f.file, line: f.line, title: f.title, severity: f.severity,
      destination: f.destination, credential: f.credential, placement: f.placement, credentialSource: f.credentialSource,
      method: f.method, headerName: f.headerName, endpoint: f.endpoint, api: f.api, fingerprint: f.fingerprint,
      code: "", confidence: "", impact: "", rule: "", policyReference: "",
    })),
  };
}

export function completeActivity(activity: WorkspaceActivity[], reports: Report[]) {
  const recorded = new Set(activity.filter(item => ["report-recorded", "report-imported"].includes(item.kind)).map(item => item.reportId));
  const items = [...activity];
  for (const report of reports) {
    if (!recorded.has(report.id) && !isDemoReport(report)) items.push({
      id: report.id, kind: report.provenance === "repository" || report.provenance === "zip" ? "report-recorded" : "report-imported",
      createdAt: report.createdAt, label: report.name, detail: report.version, projectId: report.projectId, reportId: report.id,
    });
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 300);
}

export class ChangedIndex extends Error {}

// Report contents are immutable. Reuse known reports on changes to a review,
// project or job. Load only consecutive missing ranges, in stable cursor order.
export async function assembleWorkspace(index: WorkspaceIndex, cached: Report[], load: (after: string, limit: number) => Promise<Report[]>) {
  const known = new Map(cached.map(report => [report.id, report]));
  const { workspace, reportKeys } = index;
  const reports: Report[] = [];
  const reusable = (i: number) => {
    const [id, stamp] = reportKeys[i];
    const report = known.get(id);
    return report?.createdAt === stamp ? report : undefined;
  };
  for (let i = 0; i < reportKeys.length;) {
    const saved = reusable(i);
    if (saved) { reports.push(saved); i++; continue; }
    let end = i + 1;
    while (end < reportKeys.length && end - i < reportPageSize && !reusable(end)) end++;
    const page = await load(i ? reportKeys[i - 1][0] : "", end - i);
    if (page.length !== end - i || page.some((r, j) => r.id !== reportKeys[i+j][0] || r.createdAt !== reportKeys[i+j][1])) {
      throw new ChangedIndex("Report history changed while loading. Refresh the workspace.");
    }
    reports.push(...page);
    i = end;
  }
  return { ...workspace, reports, activity: completeActivity(workspace.activity, reports) };
}
