import type { WorkspaceDatabase } from "./workspace-database";

export async function ready(db: WorkspaceDatabase, required: string[], now = Date.now()) {
  // Validate required schema and read access without fetching any private rows.
  await db.query(`SELECT r.id, i.attempts, s.expires_at, l.used, a.user_id, p.days FROM public.reports r,
    nimoros.inspection_runs i, nimoros.workspace_sessions s, nimoros.request_limits l, nimoros.workspace_accounts a,
    nimoros.report_retention p LIMIT 0`);
  if (!required.length) return true;
  const rows = await db.query("SELECT worker,checked_at FROM nimoros.worker_heartbeats");
  return required.every(name => rows.some(row => {
    const age = now - Date.parse(String(row.checked_at));
    return row.worker === name && age >= -60000 && age < 180000;
  }));
}
