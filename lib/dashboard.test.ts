import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboardSummary, monitoringSummary, priorityQueue } from "./dashboard";
import { marketV1, marketV11 } from "./fixtures";
import type { Report } from "./model";
import type { MonitorAlert, Watch } from "./monitoring";
import { emptyWorkspace } from "./workspace";

const now = Date.parse("2026-12-13T08:00:00Z");
const before: Report = { ...marketV1, provenance: "repository", id: "a", createdAt: "2026-12-03T01:00:00Z" };
const current: Report = { ...marketV11, provenance: "repository", id: "b", createdAt: "2026-12-12T01:00:00Z" };
const violation = current.findings.find(finding => finding.status === "violation")!;
function imported(report: Report): Report {
  return { ...report, id: "imported-" + report.id, projectId: "imported-project", provenance: "imported",
    importedFrom: { projectId: report.projectId, reportId: report.id, provenance: report.provenance } };
}

test("dashboard has no example, preview, failed or imported demo data, including activity", () => {
  const summary = dashboardSummary({ ...emptyWorkspace,
    activity: [{ id: "1", createdAt: current.createdAt, label: "Example", kind: "report-imported", reportId: marketV11.id }],
    reports: [marketV11, imported(marketV11), { ...current, id: "preview-b" }, { ...current, execution: "failed" }],
  }, now);
  assert.equal(summary.reports.length, 0);
  assert.equal(summary.activity.length, 0);
  assert.equal(summary.violationTrend, null);
  assert.deepEqual(priorityQueue(summary, []), []);
});

test("metrics use the latest saved inspection for each scope and deduplicate reimports", () => {
  const summary = dashboardSummary({ ...emptyWorkspace,
    reports: [before, imported(current), current, { ...before, id: "c", scope: "nested", createdAt: current.createdAt }],
  }, now);
  assert.equal(summary.reports.length, 3);
  assert.deepEqual(summary.newest.map(report => report.id), ["b", "c"]);
  assert.equal(summary.violations.length, 1);
  assert.equal(summary.violationTrend, 1);
  assert.equal(summary.addedSkills, 1);
  assert.equal(summary.insight.credentialCount, 1);
  assert.equal(summary.insight.affected, 1);
});

test("review decisions affect pending counts but preserve recorded violations, including expiry", () => {
  const workspace = { ...emptyWorkspace, reports: [current], findingDecisions: { [current.id]: {
    [violation.id]: { action: "suppressed" as const, reason: "Deferred", expiresAt: new Date(now + 1000).toISOString() },
  } } };
  const summary = dashboardSummary(workspace, now);
  assert.equal(summary.pending.length, 0);
  assert.equal(summary.violations[0].reviewed, true);
  assert.equal(summary.insight.credentialCount, 0);
  assert.equal(dashboardSummary(workspace, now + 1001).pending.length, 1);
});

test("priority merges matching evidence, excludes inactive alerts and counts unique watched projects", () => {
  const summary = dashboardSummary({ ...emptyWorkspace, reports: [current, before],
    baselines: [{ projectId: before.projectId, reportId: before.id, selectedAt: before.createdAt }] }, now);
  const watch: Watch = {
    id: "watch", repository: current.source, projectId: current.projectId, scope: "", ref: "main", channel: "branch",
    baselineId: before.id, policyVersion: 1, cadenceMinutes: 60, paused: false, generation: 0, lastSuccessAt: null,
    lastRevision: "", lastReportId: current.id, nextCheckAt: current.createdAt, error: null, failures: 0, jobId: null, checking: false,
  };
  const alert: MonitorAlert = {
    id: "alert", watchId: watch.id, reportId: current.id, baselineId: before.id, findingId: violation.id,
    kind: "credential-destination", title: "New credential destination", createdAt: current.createdAt,
    status: "unread", snoozedUntil: null, change: "upstream",
  };
  const monitoring = monitoringSummary({
    watches: [watch, { ...watch, id: "another" }, { ...watch, projectId: "paused", paused: true }],
    alerts: [alert, { ...alert, status: "resolved" }, { ...alert, status: "acknowledged" }, { ...alert, status: "snoozed" }],
  }, summary.reports);
  assert.equal(monitoring.watches, 2);
  assert.equal(monitoring.projects, 1);
  assert.equal(monitoring.alerts.length, 1);
  assert.equal(summary.pending.length, 1);
  assert.equal(summary.access.length, 1);
  assert.equal(summary.insight.newRequests, 1);
  const queue = priorityQueue(summary, monitoring.alerts);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].source, "monitoring");
  assert.equal(queue[0].href, "/app/reports/b?tab=evidence&finding=" + violation.id);
});
