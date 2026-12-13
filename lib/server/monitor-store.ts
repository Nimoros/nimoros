import { randomUUID } from "node:crypto";
import { inspectionEngine, inspectionRuleset } from "../analysis/report";
import type { MonitorAlert, MonitoringState, Watch } from "../monitoring";
import { readStoredReport } from "../analysis/engine";
import { parseRepositoryInput } from "../repository";
import { activeJob } from "../workspace";
import { downloadRevision, resolveWatchedRevision, type RepositorySource, type ResolvedRevision } from "./github";
import { WorkspaceError } from "./http";
import { monitorId, recordUpstreamAlerts } from "./monitor-alerts";
import type { RepositoryScan } from "./scan";
import { runInspectionWorker } from "./worker";
import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";
import { WorkspaceStore } from "./workspace-store";

interface Provider {
  resolve: typeof resolveWatchedRevision;
  download: (revision: ResolvedRevision, directory: string, signal: AbortSignal) => Promise<RepositorySource>;
  inspect: (source: RepositorySource, signal: AbortSignal) => Promise<RepositoryScan>;
}
type Row = Record<string, unknown>;
interface Lease { workspace: string; token: string; generation: number; watch: Watch }
const unavailable = () => new WorkspaceError("Item not found in this workspace.", 404);
const controllers = new Map<string, AbortController>();
const leaseMs = 120000;
function decode(row: Row): Watch {
  return { ...JSON.parse(String(row.data)), generation: Number(row.generation), paused: Boolean(Number(row.paused)), nextCheckAt: String(row.due_at), checking: !!row.lease_token };
}
async function ownedRow(db: WorkspaceDatabase, workspace: string, id: string) {
  const [row] = await db.query("SELECT * FROM nimoros.watch_subscriptions WHERE workspace=? AND id=?", [workspace, id]);
  if (!row) throw unavailable();
  return row;
}
export class MonitorStore {
  constructor(readonly db: WorkspaceDatabase, private now: () => number = Date.now,
    private provider: Provider = { resolve: resolveWatchedRevision, download: downloadRevision, inspect: runInspectionWorker }) {}
  private iso(delta = 0) { return new Date(this.now() + delta).toISOString(); }
  async list(workspace: string): Promise<MonitoringState> {
    return this.db.transaction(workspace, false, async db => {
      const watches = await db.query("SELECT * FROM nimoros.watch_subscriptions WHERE workspace=? ORDER BY due_at,id", [workspace]);
      const alerts = await db.query("SELECT data FROM nimoros.monitor_alerts WHERE workspace=? ORDER BY created_at DESC,id", [workspace]);
      return { watches: watches.map(decode), alerts: alerts.map(row => {
        const alert: MonitorAlert = JSON.parse(String(row.data));
        if (alert.status === "snoozed" && alert.snoozedUntil && alert.snoozedUntil <= this.iso()) { alert.status = "unread"; alert.snoozedUntil = null; }
        return alert;
      }) };
    });
  }
  async create(workspace: string, args: Record<string, unknown>) {
    if (typeof args.reportId !== "string") throw unavailable();
    const reportId = args.reportId;
    const channel = args.channel ?? "branch";
    const cadence = args.cadenceMinutes ?? 60;
    if (!Number.isSafeInteger(cadence) || Number(cadence) < 5 || Number(cadence) > 10080 ||
      (channel !== "branch" && channel !== "tag" && channel !== "release")) throw new WorkspaceError("Choose a channel and a cadence between 5 and 10080 minutes.", 400);
    await this.db.transaction(workspace, true, async db => {
      const [row] = await db.query("SELECT data,decision FROM public.reports WHERE workspace=? AND id=?", [workspace, reportId]);
      if (!row) throw unavailable();
      const report = readStoredReport(row.data);
      if (report.provenance !== "repository" || !report.id.startsWith("inspection-") || report.execution !== "completed" || !report.revision) throw new WorkspaceError("Choose a completed public repository inspection.", 422);
      const selected = await db.query("SELECT report FROM nimoros.access_baselines WHERE workspace=? AND report=?", [workspace, report.id]);
      if ((!row.decision || JSON.parse(String(row.decision)).action !== "acknowledged") && !selected.length) throw new WorkspaceError("Accept the report or select a reviewed access baseline first.", 422);
      const ref = channel === "release" ? "latest" : typeof args.ref === "string" ? args.ref.trim() : "";
      if (!ref || /^[a-f0-9]{7,40}$/i.test(ref)) throw new WorkspaceError("Choose a moving branch, tag, or release channel.", 400);
      try { parseRepositoryInput(report.source, ref); } catch { throw new WorkspaceError("Invalid repository reference.", 400); }
      const version = args.policyVersion ?? report.policy?.version;
      if (!Number.isSafeInteger(version) || !((await db.query("SELECT version FROM nimoros.policy_versions WHERE workspace=? AND project=? AND version=?", [workspace, report.projectId, Number(version)]))[0])) throw new WorkspaceError("Choose a saved version of this project's policy.", 422);
      const id = monitorId("watch", [report.projectId, report.scope ?? "", channel, ref, report.id, version]);
      const watch: Watch = { id, repository: report.source, projectId: report.projectId, scope: report.scope ?? "", channel, ref,
        baselineId: report.id, lastRevision: report.revision, lastReportId: report.id, policyVersion: Number(version), cadenceMinutes: Number(cadence),
        generation: 0, lastSuccessAt: null, error: null, failures: 0, paused: false, checking: false, jobId: null, nextCheckAt: this.iso() };
      const [count] = await db.query("SELECT count(*) AS count FROM nimoros.watch_subscriptions WHERE workspace=?", [workspace]);
      if (Number(count.count) >= 100 && !(await db.query("SELECT id FROM nimoros.watch_subscriptions WHERE workspace=? AND id=?", [workspace,id])).length) throw new WorkspaceError("Workspace watch limit reached.", 429);
      await db.query("INSERT INTO nimoros.watch_subscriptions(workspace,id,paused,generation,due_at,data) VALUES(?,?,0,0,?,?) ON CONFLICT(workspace,id) DO NOTHING",
        [workspace, id, watch.nextCheckAt, JSON.stringify(watch)]);
    });
  }
  async mutate(workspace: string, args: Record<string, unknown>) {
    if (args.action === "watch") return this.create(workspace, args);
    if (typeof args.id !== "string" || args.id.length > 100) throw unavailable();
    const id = args.id;
    if (args.action === "pause" || args.action === "resume" || args.action === "recheck") {
      const action = args.action;
      await this.db.transaction(workspace, true, async db => {
        const row = await ownedRow(db, workspace, id);
        const watch = decode(row);
        if (action === "recheck" && watch.paused) throw new WorkspaceError("Resume the watch before rechecking.", 409);
        if ((action === "pause" && watch.paused) || (action === "resume" && !watch.paused)) return;
        if (row.lease_token) controllers.get(String(row.lease_token))?.abort();
        if (watch.jobId) {
          const store = new WorkspaceStore(db);
          const job = await store.job(workspace, watch.jobId);
          if (job && activeJob(job.status)) await store.stopJob(workspace, job.id, "cancelled");
        }
        watch.jobId = null;
        await db.query("UPDATE nimoros.watch_subscriptions SET paused=?,due_at=?,generation=generation+1,lease_token=NULL,lease_until=NULL,data=? WHERE workspace=? AND id=?",
          [action === "pause" ? 1 : 0, this.iso(), JSON.stringify(watch), workspace, id]);
      });
      return;
    }
    const states = { read: "read", acknowledge: "acknowledged", resolve: "resolved", snooze: "snoozed" } as const;
    const action = args.action;
    if (typeof action !== "string" || !Object.hasOwn(states, action)) throw new WorkspaceError("Unsupported monitoring action.", 400);
    const until = args.until === undefined ? this.iso(86400000) : args.until;
    if (action === "snooze" && (typeof until !== "string" || !Number.isFinite(Date.parse(until)) || Date.parse(until) <= this.now() || Date.parse(until) > this.now() + 365 * 86400000)) throw new WorkspaceError("Choose a future snooze time within a year.", 400);
    await this.db.transaction(workspace, true, async db => {
      const [row] = await db.query("SELECT data FROM nimoros.monitor_alerts WHERE workspace=? AND id=?", [workspace,id]);
      if (!row) throw unavailable();
      const alert: MonitorAlert = JSON.parse(String(row.data));
      alert.status = states[action as keyof typeof states]; alert.snoozedUntil = action === "snooze" ? new Date(String(until)).toISOString() : null;
      await db.query("UPDATE nimoros.monitor_alerts SET data=? WHERE workspace=? AND id=?", [JSON.stringify(alert), workspace, id]);
    });
  }

  private async claim(remaining = 2): Promise<Lease[]> {
    // A transaction advisory lock serializes claimers on PostgreSQL. Each
    // row also uses a compare-and-swap against workspace mutations.
    return this.db.transaction("nimoros.monitor.scheduler", true, async db => {
      const now = this.iso();
      const [active] = await db.query("SELECT count(*) AS n FROM nimoros.watch_subscriptions WHERE lease_until>?", [now]);
      const limit = Math.min(remaining, Math.max(0, 2 - Number(active.n)));
      if (!limit) return [];
      const rows = await db.query("SELECT * FROM nimoros.watch_subscriptions WHERE paused=0 AND due_at<=? AND (lease_until IS NULL OR lease_until<=?) ORDER BY due_at,workspace,id LIMIT ?", [now, now, limit]);
      const leases: Lease[] = [];
      for (const row of rows) {
        const token = randomUUID();
        const workspace = String(row.workspace);
        const watch = decode(row);
        const [claimed] = await db.query("UPDATE nimoros.watch_subscriptions SET lease_until=?,lease_token=?,generation=generation+1 WHERE workspace=? AND id=? AND generation=? AND paused=0 AND due_at<=? AND (lease_until IS NULL OR lease_until<=?) RETURNING generation",
          [this.iso(leaseMs), token, workspace, watch.id, watch.generation, now, now]);
        if (claimed) leases.push({ workspace, watch, token, generation: Number(claimed.generation) });
      }
      return leases;
    });
  }
  private async owned<T>(lease: Lease, work: (db: WorkspaceDatabase, watch: Watch) => Promise<T>) {
    return this.db.transaction(lease.workspace, true, async db => {
      // Hold the row through every job transition as well as final publication.
      // Claimers use a separate fleet-wide lock to enforce the worker limit.
      const [row] = await db.query("UPDATE nimoros.watch_subscriptions SET generation=generation WHERE workspace=? AND id=? AND generation=? AND lease_token=? AND lease_until>? RETURNING *",
        [lease.workspace, lease.watch.id, lease.generation, lease.token, this.iso()]);
      if (!row) throw new WorkspaceError("Watch lease superseded.", 409);
      return work(db, decode(row));
    });
  }
  private async finish(db: WorkspaceDatabase, lease: Lease, watch: Watch, delay: number) {
    const [saved] = await db.query("UPDATE nimoros.watch_subscriptions SET data=?,due_at=?,lease_token=NULL,lease_until=NULL WHERE workspace=? AND id=? AND lease_token=? AND generation=? RETURNING id",
      [JSON.stringify(watch), this.iso(delay), lease.workspace, watch.id, lease.token, lease.generation]);
    if (!saved) throw new WorkspaceError("Watch lease superseded.", 409);
  }
  private async process(lease: Lease) {
    const { workspace } = lease;
    const controller = new AbortController();
    controllers.set(lease.token, controller);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]);
    try {
      const last = await this.owned(lease, async (db, watch) => {
        const store = new WorkspaceStore(db);
        if (watch.jobId) {
          const job = await store.job(workspace, watch.jobId);
          if (job && activeJob(job.status)) await store.stopJob(workspace, job.id, "cancelled");
        }
        return store.report(workspace, watch.lastReportId);
      });
      const revision = await this.provider.resolve(lease.watch.repository, lease.watch.ref, lease.watch.channel, signal);
      if (revision.project.id !== lease.watch.projectId) throw new WorkspaceError("The monitored repository identity changed.", 422);
      const same = last?.revision === revision.revision && last.engine === inspectionEngine && last.ruleset === inspectionRuleset && last.policy?.version === lease.watch.policyVersion;
      if (same) {
        await this.owned(lease, async (db, watch) => {
          watch.lastSuccessAt = this.iso(); watch.failures = 0; watch.error = null;
          await this.finish(db, lease, watch, watch.cadenceMinutes * 60000);
        });
        return "unchanged";
      }
      const job = await this.owned(lease, async (db, watch) => {
        const store = new WorkspaceStore(db);
        const job = await store.enqueue(workspace, lease.token, { repository: watch.repository, scope: watch.scope, ref: revision.revision, policyVersion: watch.policyVersion }, "monitor");
        if (!await store.transitionJob(workspace, job.id, "queued", "fetching")) throw new WorkspaceError("Inspection cancelled.", 409);
        watch.jobId = job.id;
        await db.query("UPDATE nimoros.watch_subscriptions SET data=? WHERE workspace=? AND id=?", [JSON.stringify(watch), workspace, watch.id]);
        return job;
      });
      const source = await this.provider.download(revision, lease.watch.scope, signal);
      if (source.project.id !== lease.watch.projectId || source.revision !== revision.revision || (source.scope ?? "") !== lease.watch.scope) throw new WorkspaceError("Pinned inspection identity changed.", 422);
      await this.owned(lease, async db => {
        if (!(await new WorkspaceStore(db).transitionJob(workspace, job.id, "fetching", "parsing"))) throw new WorkspaceError("Inspection cancelled.", 409);
      });
      const scan = await this.provider.inspect(source, signal);
      await this.owned(lease, async (db, watch) => {
        const store = new WorkspaceStore(db);
        if (!await store.transitionJob(workspace, job.id, "parsing", "evaluating") || !await store.transitionJob(workspace, job.id, "evaluating", "generating")) throw new WorkspaceError("Inspection cancelled.", 409);
        const finished = await store.finishJob(workspace, job.id, source, scan);
        const report = finished?.reportId && await store.report(workspace, finished.reportId);
        const baseline = await store.report(workspace, watch.baselineId);
        if (!report || !baseline) throw unavailable();
        await recordUpstreamAlerts(db, workspace, watch, baseline, report, this.iso(), watch.lastRevision !== revision.revision);
        watch.lastRevision = revision.revision; watch.lastReportId = report.id; watch.lastSuccessAt = this.iso(); watch.error = null; watch.failures = 0;
        await this.finish(db, lease, watch, watch.cadenceMinutes * 60000);
      });
      return "inspected";
    } catch (cause) {
      try {
        await this.owned(lease, async (db, watch) => {
          watch.failures++;
          const limited = cause instanceof WorkspaceError && cause.status === 429;
          watch.error = limited ? "Provider rate limit reached. Retry scheduled." : "Check failed or was cancelled. Retry scheduled.";
          if (watch.jobId) {
            const store = new WorkspaceStore(db);
            const job = await store.job(workspace, watch.jobId);
            if (job && activeJob(job.status)) await store.stopJob(workspace, job.id, "failed", watch.error);
          }
          await this.finish(db, lease, watch, Math.min(86400000, (limited ? 900000 : 60000) * 2 ** Math.min(watch.failures - 1, 10)));
        });
      } catch (error) { if (!(error instanceof WorkspaceError && error.status === 409)) throw error; }
      return "failed";
    } finally { controllers.delete(lease.token); }
  }
  async tick(remaining = 2) {
    const leases = await this.claim(remaining);
    return Promise.all(leases.map(lease => this.process(lease)));
  }

  // Keep two concurrent checks fleet-wide, but refill available slots during
  // the same scheduler invocation while there is due work.
  async drain() {
    const deadline = this.now() + 45_000;
    const results = [];
    while (results.length < 32 && this.now() < deadline) {
      const batch = await this.tick(32 - results.length);
      if (!batch.length) break;
      results.push(...batch);
    }
    return results;
  }
}
export function getMonitorStore() { return new MonitorStore(getWorkspaceDatabase()); }
