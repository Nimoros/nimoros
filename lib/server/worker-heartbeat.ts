import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";

export async function recordHeartbeat(worker: string, db: WorkspaceDatabase = getWorkspaceDatabase()) {
  await db.query(`INSERT INTO nimoros.worker_heartbeats(worker,checked_at) VALUES(?,?)
    ON CONFLICT(worker) DO UPDATE SET checked_at=excluded.checked_at
    WHERE worker_heartbeats.checked_at < excluded.checked_at`, [worker, new Date().toISOString()]);
}
