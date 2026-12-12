import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { RuntimeAuditEvent, RuntimeAuditExport, RuntimeAuditRun } from "./audit-format";

const schema = "nimoros.runtime-audit/1";
type FinalStatus = Exclude<RuntimeAuditRun["status"], "running">;

// These tables live in the owning user's protected local approval database.
// A stop request marks a run, so a stale command can never signal a reused PID.
export class LocalRuntimeAudit {
  constructor(private db: DatabaseSync) {
    db.exec(`CREATE TABLE IF NOT EXISTS runtime_runs (
      id TEXT PRIMARY KEY, started TEXT NOT NULL, finished TEXT, digest TEXT NOT NULL,
      policy TEXT NOT NULL, status TEXT NOT NULL, stop_requested INTEGER NOT NULL DEFAULT 0,
      owner_pid INTEGER NOT NULL, deadline INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS runtime_events (
      sequence INTEGER PRIMARY KEY, run TEXT NOT NULL, at TEXT NOT NULL, type TEXT NOT NULL, operation TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS runtime_events_run ON runtime_events(run,sequence);`);
  }

  begin(digest: string, policy: string, timeoutMs: number) {
    if (![digest, policy].every(hash => /^[a-f0-9]{64}$/.test(hash))) throw new Error("Invalid runtime digest.");
    const id = "run-" + randomUUID();
    this.db.prepare("INSERT INTO runtime_runs(id,started,digest,policy,status,owner_pid,deadline) VALUES(?,?,?,?,?,?,?)")
      .run(id, new Date().toISOString(), "sha256:" + digest, "sha256:" + policy, "running", process.pid, Date.now() + timeoutMs);
    return id;
  }

  event(id: string, type: RuntimeAuditEvent["type"], operation: RuntimeAuditEvent["operation"]) {
    this.db.prepare(`INSERT INTO runtime_events(run,at,type,operation)
      SELECT id,?,?,? FROM runtime_runs WHERE id=? AND status='running'`).run(new Date().toISOString(), type, operation, id);
  }

  finish(id: string, status: FinalStatus) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.event(id, status, "module");
      this.db.prepare("UPDATE runtime_runs SET status=?,finished=? WHERE id=? AND status='running'").run(status, new Date().toISOString(), id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  stop(id: string) {
    return this.db.prepare("UPDATE runtime_runs SET stop_requested=1 WHERE id=? AND status='running'").run(id).changes === 1;
  }

  stopRequested(id: string) {
    return this.db.prepare("SELECT stop_requested FROM runtime_runs WHERE id=?").get(id)?.stop_requested === 1;
  }

  latest(): RuntimeAuditExport {
    // A killed CLI cannot write its terminal event. Record the missed local
    // deadline without claiming the guest completed. Never signal another PID.
    const abandoned = this.db.prepare("SELECT id FROM runtime_runs WHERE status='running' AND deadline < ?").all(Date.now() - 5000);
    for (const row of abandoned) this.finish(String(row.id), "timed_out");
    const rows = this.db.prepare("SELECT id,started,finished,digest,policy,status FROM runtime_runs ORDER BY started DESC,id DESC LIMIT 100").all();
    const events = this.db.prepare("SELECT at,type,operation FROM runtime_events WHERE run=? ORDER BY sequence DESC LIMIT 128");
    return { schema, runs: rows.map(row => ({
      id: String(row.id), digest: String(row.digest), policyDigest: String(row.policy), backend: "wasm" as const,
      startedAt: String(row.started), finishedAt: row.finished === null ? null : String(row.finished), status: row.status as RuntimeAuditRun["status"],
      events: events.all(row.id).reverse().map(event => ({ at: String(event.at), type: event.type as RuntimeAuditEvent["type"],
        operation: event.operation as RuntimeAuditEvent["operation"] })),
    })) };
  }
}
