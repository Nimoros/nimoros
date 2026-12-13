import { createHash } from "node:crypto";
import { engineHashKey } from "../analysis/engine";
import { compareAccess } from "../baseline-changes";
import { compareReports, exactOrigin } from "../evaluation";
import type { Inventory } from "../installed/inventory";
import type { MonitorAlert, Watch } from "../monitoring";
import type { Report } from "../model";
import { enqueueNotifications } from "./notifications";
import type { WorkspaceDatabase } from "./workspace-database";

export function monitorId(prefix: string, parts: unknown[]) {
  return prefix + "-" + createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}

async function insertAlert(db: WorkspaceDatabase, workspace: string, input: Omit<MonitorAlert, "status" | "snoozedUntil">) {
  const alert: MonitorAlert = { ...input, status: "unread", snoozedUntil: null };
  const saved = await db.query("INSERT INTO nimoros.monitor_alerts(workspace,id,created_at,data) VALUES(?,?,?,?) ON CONFLICT(workspace,id) DO NOTHING RETURNING id",
    [workspace, alert.id, alert.createdAt, JSON.stringify(alert)]);
  if (saved.length) await enqueueNotifications(db, workspace, alert.id, alert.kind);
}

export async function recordIntegrityAlerts(db: WorkspaceDatabase, workspace: string, deviceId: string, inventory: Inventory) {
  for (const skill of inventory.skills) {
    if (skill.integrity !== "modified" && skill.integrity !== "missing") continue;
    const owned = skill.reportId && await db.query("SELECT id FROM public.reports WHERE workspace=? AND id=?", [workspace, skill.reportId]);
    await insertAlert(db, workspace, {
      id: monitorId("alert", ["installed", deviceId, skill.id, skill.digest, skill.integrity, skill.reportId]),
      watchId: null, reportId: owned?.length ? skill.reportId! : null, baselineId: null, findingId: null,
      kind: "integrity-drift", title: skill.integrity === "modified" ? "Installed content changed" : "Approved installed skill is missing",
      createdAt: inventory.observedAt, change: "installed",
    });
  }
}

export async function recordUpstreamAlerts(db: WorkspaceDatabase, workspace: string, watch: Watch, baseline: Report, report: Report, now: string, upstreamChanged: boolean) {
  const common = { watchId: watch.id, reportId: report.id, baselineId: baseline.id, createdAt: now, change: upstreamChanged ? "upstream" as const : "analysis" as const };
  const alerted = new Set<string>();
  const add = async (kind: MonitorAlert["kind"], title: string, key: string, findingId: string | null = null) => {
    if (findingId) alerted.add(findingId);
    await insertAlert(db, workspace, { ...common, kind, title, findingId, id: monitorId("alert", [watch.id, baseline.id, report.policy?.version, engineHashKey(report.engine), report.ruleset, key]) });
  };
  for (const change of compareAccess(baseline, report).changes) {
    const finding = change.after;
    if (!finding || change.kind === "removed") continue;
    const newDestination = Boolean(finding.credential && finding.destination && !baseline.findings.some(previous =>
      previous.credential === finding.credential && previous.destination && exactOrigin(previous.destination) === exactOrigin(finding.destination!)));
    await add(newDestination ? "credential-destination" : "expanded-access",
      newDestination ? "New credential destination" : "Access expanded", change.id, finding.id);
  }
  const priorViolations = new Set(baseline.findings.filter(f => f.status === "violation").map(f => f.fingerprint ?? f.id));
  for (const finding of report.findings) {
    if (finding.status === "violation" && !alerted.has(finding.id) && !priorViolations.has(finding.fingerprint ?? finding.id)) {
      await add("policy-violation", "New policy violation", "policy:" + (finding.fingerprint ?? finding.id), finding.id);
    }
  }
  const delta = compareReports(baseline, report);
  if (Object.values(delta.dependencies).some(list => list.length)) await add("dependency-change", "Dependency metadata changed", "dependencies:" + JSON.stringify(delta.dependencies));
  if (report.coverage.analyzedFiles.length < baseline.coverage.analyzedFiles.length ||
    (["unsupportedFiles", "parseFailures", "unresolvedDestinations", "limits", "excludedFiles"] as const)
      .some(key => (report.coverage[key]?.length ?? 0) > (baseline.coverage[key]?.length ?? 0))) {
    await add("coverage-regression", "Analysis coverage decreased", "coverage:" + JSON.stringify(delta.coverage));
  }
}
