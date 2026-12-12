import { hasPartialCoverage } from "./evaluation";
import type { Finding, Report, Severity, WorkspaceSnapshot } from "./model";
import { alertHref, type MonitoringState, type MonitorAlert } from "./monitoring";
import { accessChangeQueue, severityOf, workspaceSummary } from "./report-summary";
import { isSavedInspection } from "./inspection-activity";
import { reportScopeKey } from "./workspace";

const week = 7 * 24 * 60 * 60 * 1000;
const urgency: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };
const alertPriority: Record<MonitorAlert["kind"], number> = {
  "credential-destination": 0, "policy-violation": 0, "integrity-drift": 0,
  "expanded-access": 1, "coverage-regression": 1, "dependency-change": 2,
};

export interface PriorityItem {
  key: string;
  evidence?: string;
  href: string;
  title: string;
  detail: string;
  label: string;
  level?: Severity;
  rank: number;
  createdAt: string;
  source: "finding" | "change" | "monitoring";
  reviewed?: boolean;
}

function byPriority(a: PriorityItem, b: PriorityItem) {
  return a.rank - b.rank || Date.parse(b.createdAt) - Date.parse(a.createdAt);
}

function evidenceLink(report: Report, finding: Finding) {
  return "/app/reports/" + encodeURIComponent(report.id) + "?" + new URLSearchParams({ tab: "evidence", finding: finding.id });
}

function findingItem(report: Report, finding: Finding, reviewed: boolean): PriorityItem {
  const level = severityOf(finding);
  const href = evidenceLink(report, finding);
  return {
    key: href, href, title: finding.title, detail: report.name + " · " + finding.file + ":" + finding.line,
    label: reviewed ? "Reviewed" : finding.status === "violation" ? "Policy violation" : "Review required",
    level, reviewed, source: "finding", createdAt: report.createdAt,
    rank: reviewed ? 10 : urgency[level] + (finding.status === "violation" ? 0 : .4),
  };
}

// An exported report can be imported back into its original workspace. Prefer
// the native inspection, never a duplicate copy with separate review state.
function inspectionHistory(reports: Report[]) {
  const eligible = reports.filter(isSavedInspection);
  const unique = new Map<string, Report>();
  for (const report of eligible) {
    const origin = report.importedFrom;
    const identity = JSON.stringify([origin?.projectId ?? report.projectId, origin?.reportId ?? report.id,
      origin?.provenance ?? report.provenance, report.source, report.scope ?? "", report.createdAt]);
    if (!origin || !unique.has(identity)) unique.set(identity, report);
  }
  return [...unique.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function dashboardSummary(workspace: WorkspaceSnapshot, now: number) {
  const reports = inspectionHistory(workspace.reports);
  const saved = { ...workspace, reports };
  const { newest, open } = workspaceSummary(saved, now);
  const pending = open.map(({ report, finding }) => findingItem(report, finding, false)).sort(byPriority);
  const pendingFindings = new Set(open.map(({ finding }) => finding));
  const violations = newest.flatMap(report => report.findings.filter(f => f.status === "violation")
    .map(f => findingItem(report, f, !pendingFindings.has(f)))).sort(byPriority);

  const changes = accessChangeQueue(saved, now);
  const access = changes.map(({ current, change }): PriorityItem => {
    const href = "/app/reports/" + encodeURIComponent(current.id) + "?" + new URLSearchParams({ tab: "changes", change: change.id });
    const level = change.after ? severityOf(change.after) : undefined;
    return {
      key: href, evidence: change.after ? evidenceLink(current, change.after) : undefined, href,
      title: change.title, detail: current.name + " · " + change.detail,
      label: change.kind === "removed" ? "No longer observed" : change.kind === "added" ? "New access" : "Access changed",
      level, rank: level ? urgency[level] : 4, createdAt: current.createdAt, source: "change",
    };
  }).sort(byPriority);

  const previous = new Map<string, Report>();
  for (const report of reports) {
    const scope = reportScopeKey(report);
    if (Date.parse(report.createdAt) <= now - week && !previous.has(scope)) previous.set(scope, report);
  }
  const oldViolations = [...previous.values()].reduce((sum, report) => sum +
    report.findings.filter(f => f.status === "violation").length, 0);
  const available = new Set(reports.map(report => report.id));
  const activity = workspace.activity.filter(event => !event.reportId || available.has(event.reportId)).slice(0, 4);
  const credentials = open.filter(({ finding }) => finding.credential || finding.credentialSource);
  const affected = new Set(credentials.map(item => item.report.id)).size;
  const focus = changes.find(item => item.change.after?.status === "violation") ?? changes[0];
  const selected = focus?.current ?? credentials[0]?.report ?? open[0]?.report ?? newest[0];
  return {
    reports, newest, pending, violations, access, activity,
    addedSkills: newest.length - previous.size,
    violationTrend: previous.size ? violations.length - oldViolations : null,
    high: pending.filter(item => item.level === "high").length,
    insight: {
      selected, baseline: focus?.baseline, credentialCount: credentials.length, affected,
      partial: newest.filter(hasPartialCoverage).length,
      newRequests: changes.filter(item => item.change.kind === "added" && item.change.after?.operation === "external_api").length,
    },
  };
}

export function monitoringSummary(data: MonitoringState, reports: Report[]) {
  const active = data.watches.filter(watch => !watch.paused);
  const byId = new Map(reports.map(report => [report.id, report]));
  const alerts = data.alerts.filter(alert => alert.status === "unread" || alert.status === "read").map((alert): PriorityItem => {
    const report = alert.reportId ? byId.get(alert.reportId) : undefined;
    const finding = alert.findingId ? report?.findings.find(item => item.id === alert.findingId) : undefined;
    const href = alertHref(alert);
    const level = finding && severityOf(finding);
    return {
      key: alert.id, evidence: alert.findingId && alert.reportId ? href : undefined, href, title: alert.title,
      detail: report?.name ?? (alert.change === "installed" ? "Installed skill" : "Workspace monitoring"),
      label: alert.status === "unread" ? "Unread alert" : "Open alert", level,
      rank: level ? urgency[level] : alertPriority[alert.kind], createdAt: alert.createdAt, source: "monitoring",
    };
  }).sort(byPriority);
  return { projects: new Set(active.map(watch => watch.projectId)).size, watches: active.length, alerts };
}

export function priorityQueue(summary: ReturnType<typeof dashboardSummary>, alerts: PriorityItem[]) {
  // An upstream change can have a matching watch alert and an open finding.
  // Keep one entry per piece of evidence in the combined view.
  const unique = new Map<string, PriorityItem>();
  for (const row of [...alerts, ...summary.access, ...summary.pending]) {
    const key = row.evidence ?? row.key;
    if (!unique.has(key)) unique.set(key, row);
  }
  return [...unique.values()].sort(byPriority);
}
