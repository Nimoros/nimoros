import { randomUUID } from "node:crypto";
import type { InspectionJob } from "../model";
import { loadRepository } from "./github";
import { WorkspaceError } from "./http";
import { runInspectionWorker } from "./worker";
import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";
import { WorkspaceStore } from "./workspace-store";

const maxWorkers = 3;
const leaseMs = 75_000;
const maxAttempts = 3;
type Target = { workspace: string; id: string };
type Lease = Target & { job: InspectionJob; token: string; attempt: number };
type Outcome = "completed" | "superseded" | "retry" | "failed";

// The registry only shortens same-process cancellations. Ownership, retry
// deadlines and concurrency are enforced by database rows on every server.
const running = new Map<string, AbortController>();
const keyFor = ({ workspace, id }: Target) => workspace + ":" + id;

export class InspectionQueue {
  constructor(
    private db: WorkspaceDatabase,
    private now = Date.now,
    private provider = { load: loadRepository, inspect: runInspectionWorker },
  ) {}

  private iso(offset = 0) { return new Date(this.now() + offset).toISOString(); }

  private async claim(target?: Target): Promise<Lease | "failed" | undefined> {
    return this.db.transaction("nimoros.inspection.scheduler", true, async db => {
      const now = this.iso();
      const [count] = await db.query("SELECT count(*) AS n FROM nimoros.inspection_runs WHERE lease_until>?", [now]);
      if (Number(count.n) >= maxWorkers) return;

      // Old manual jobs can predate the leases table. Older monitor jobs had
      // the same ID prefix, so also check for those retained by a watch.
      const [row] = await db.query(`SELECT j.workspace,j.id,j.updated_at,j.status, r.attempts
        FROM nimoros.scan_jobs j LEFT JOIN nimoros.inspection_runs r ON r.workspace=j.workspace AND r.job=j.id
        WHERE j.status IN ('queued','fetching','parsing','evaluating','generating') AND j.id LIKE 'scan-%'
        AND (r.lease_until IS NULL OR r.lease_until<=?) AND (r.retry_at IS NULL OR r.retry_at<=?)
        AND (j.status='queued' OR r.job IS NOT NULL OR (j.updated_at<=? AND NOT EXISTS (
          SELECT 1 FROM nimoros.watch_subscriptions w WHERE w.workspace=j.workspace AND w.data LIKE '%"jobId":"' || j.id || '"%'
        ))) ${target ? "AND j.workspace=? AND j.id=?" : ""}
        ORDER BY j.updated_at,j.workspace,j.id LIMIT 1`,
        [now, now, this.iso(-leaseMs), ...(target ? [target.workspace, target.id] : [])]);
      if (!row) return;
      const workspace = String(row.workspace), id = String(row.id);
      // Lock the job before touching its lease, just like every transition.
      // A concurrent cancellation or successful completion wins the race.
      const [locked] = await db.query(`UPDATE nimoros.scan_jobs SET status=status
        WHERE workspace=? AND id=? AND status=? AND updated_at=? RETURNING data`,
        [workspace, id, String(row.status), String(row.updated_at)]);
      if (!locked) return;
      const store = new WorkspaceStore(db);
      const attempt = Number(row.attempts ?? 0) + 1;
      if (attempt > maxAttempts) {
        await store.stopJob(workspace, id, "failed", "The inspection was interrupted repeatedly. Retry when the service is available.");
        return "failed";
      }
      const token = randomUUID();
      await db.query(`INSERT INTO nimoros.inspection_runs(workspace,job,attempts,lease_token,lease_until) VALUES(?,?,?,?,?)
        ON CONFLICT(workspace,job) DO UPDATE SET attempts=excluded.attempts, lease_token=excluded.lease_token,
          lease_until=excluded.lease_until,retry_at=NULL`, [workspace, id, attempt, token, this.iso(leaseMs)]);
      const current = JSON.parse(String(locked.data)) as InspectionJob;
      const job = await store.transitionJob(workspace, id, current.status, "fetching");
      if (!job) throw new Error("Inconsistent inspection status.");
      return { workspace, id, job, token, attempt };
    });
  }

  private async owned<T>(lease: Lease, work: (store: WorkspaceStore, db: WorkspaceDatabase) => Promise<T>) {
    return this.db.transaction(lease.workspace, true, async db => {
      // Recheck the opaque token under the same row lock as the report write.
      // A worker returning after a lease takeover cannot publish late results.
      const [locked] = await db.query("UPDATE nimoros.scan_jobs SET status=status WHERE workspace=? AND id=? RETURNING id",
        [lease.workspace, lease.id]);
      if (!locked) return;
      const [owned] = await db.query(`SELECT 1 FROM nimoros.inspection_runs
        WHERE workspace=? AND job=? AND lease_token=? AND lease_until>?`,
        [lease.workspace, lease.id, lease.token, this.iso()]);
      if (owned) return work(new WorkspaceStore(db), db);
    });
  }

  async runOne(target?: Target): Promise<Outcome | undefined> {
    const lease = await this.claim(target);
    if (!lease || lease === "failed") return lease;
    return this.process(lease);
  }

  private async process(lease: Lease): Promise<Outcome> {
    const { workspace, id, job, attempt } = lease;
    const key = keyFor(lease);
    const controller = new AbortController();
    running.set(key, controller);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]);
    try {
      const source = await this.provider.load(job.repository, job.ref, signal, job.scope);
      if (!await this.owned(lease, store => store.transitionJob(workspace, id, "fetching", "parsing"))) return "superseded";
      const scan = await this.provider.inspect(source, signal);
      const saved = await this.owned(lease, async store => {
        if (!await store.transitionJob(workspace, id, "parsing", "evaluating")) return;
        if (!await store.transitionJob(workspace, id, "evaluating", "generating")) return;
        return store.finishJob(workspace, id, source, scan);
      });
      return saved ? "completed" : "superseded";
    } catch (error) {
      const retryable = error instanceof WorkspaceError && [502, 503, 504].includes(error.status);
      const result = await this.owned<Outcome>(lease, async (store, db) => {
        if (retryable && attempt < maxAttempts) {
          const current = await store.job(workspace, id);
          if (!current) return "superseded";
          await store.transitionJob(workspace, id, current.status, "queued");
          await db.query(`UPDATE nimoros.inspection_runs SET lease_token=NULL,lease_until=NULL,retry_at=?
            WHERE workspace=? AND job=?`, [this.iso(2_000 * 2 ** (attempt - 1)), workspace, id]);
          return "retry";
        }
        // Return a provider's rate-limit reset time directly to the user.
        await store.stopJob(workspace, id, "failed", error instanceof WorkspaceError ? error.message : "The inspection could not finish. Try it again.");
        return "failed";
      });
      return result ?? "superseded";
    } finally {
      if (running.get(key) === controller) running.delete(key);
    }
  }

  async drainBatch(remaining = maxWorkers) {
    const slots = Math.min(remaining, maxWorkers);
    if (slots < 1) return [];
    // A quiet deployment only needs one availability check per wake-up.
    const first = await this.claim();
    if (!first) return [];
    const settled = await Promise.allSettled([
      first === "failed" ? first : this.process(first),
      ...Array.from({ length: slots - 1 }, () => this.runOne()),
    ]);
    const outcomes: Outcome[] = [];
    for (const item of settled) {
      if (item.status === "rejected") throw item.reason;
      if (item.value) outcomes.push(item.value);
    }
    return outcomes;
  }
}

export async function processInspection(workspace: string, id: string) {
  try {
    const queue = new InspectionQueue(getWorkspaceDatabase());
    // Opportunistic fast path. Refill a freed slot even when the caller has
    // closed the tab. The independent queue worker covers restarts and retries.
    if (await queue.runOne({ workspace, id })) await queue.runOne();
  } catch {
    console.error("Could not update the inspection job in the workspace database.");
  }
}

export async function cancelInspection(workspace: string, id: string) {
  const job = await new WorkspaceStore(getWorkspaceDatabase()).stopJob(workspace, id, "cancelled");
  if (job.status === "cancelled") running.get(keyFor({ workspace, id }))?.abort();
  return job;
}
