import { createHash } from "node:crypto";
import { WorkspaceError } from "./http";
import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";

const allowedDays = [7, 30, 90, 365];
type Entry = { id: string; data: string };

// Route confirmation is tied to the workspace visible when Settings was opened.
export const deletionContext = (id: string) => createHash("sha256").update("confirm-delete:" + id).digest("hex");

export async function settings(db: WorkspaceDatabase, workspace: string) {
  const [policy] = await db.query("SELECT days,enabled_at FROM nimoros.report_retention WHERE workspace=?", [workspace]);
  return { days: Number(policy?.days ?? 0), enabledAt: policy?.enabled_at ?? null, context: deletionContext(workspace) };
}

export async function setRetention(db: WorkspaceDatabase, workspace: string, days: number, now = Date.now()) {
  if (days === 0) await db.query("DELETE FROM nimoros.report_retention WHERE workspace=?", [workspace]);
  else if (allowedDays.includes(days)) {
    await db.query(`INSERT INTO nimoros.report_retention(workspace,days,enabled_at) VALUES (?,?,?)
      ON CONFLICT(workspace) DO UPDATE SET days=excluded.days,enabled_at=excluded.enabled_at`,
      [workspace,days,new Date(now).toISOString()]);
  } else throw new WorkspaceError("Choose a supported retention period.", 400);
  return settings(db,workspace);
}

async function removeReport(db: WorkspaceDatabase, workspace: string, reportId: string) {
  const [row] = await db.query("SELECT project FROM public.reports WHERE workspace=? AND id=?", [workspace,reportId]);
  if (!row) throw new WorkspaceError("Report not found.",404);
  const args = [workspace,reportId];
  await db.query("DELETE FROM nimoros.explorer_snapshots WHERE id IN (SELECT public_id FROM nimoros.explorer_owners WHERE workspace=? AND report=?)",args);
  for (const table of ["explorer_previews", "finding_reviews", "access_baselines"]) {
    await db.query(`DELETE FROM nimoros.${table} WHERE workspace=? AND report=?`,args);
  }
  // These records contain JSON references. Match structured IDs, never substrings of user text.
  for (const table of ["watch_subscriptions","monitor_alerts","scan_jobs","workspace_activity","comparisons"]) {
    const records = await db.query<Entry>(`SELECT id,data FROM nimoros.${table} WHERE workspace=? AND data LIKE ?`, [workspace, "%" + reportId + "%"]);
    for (const record of records) {
      const data = JSON.parse(record.data);
      if (![data.reportId,data.baselineId,data.lastReportId,data.beforeId,data.afterId].includes(reportId)) continue;
      if (table === "watch_subscriptions" && data.jobId) {
        await db.query(`DELETE FROM nimoros.scan_jobs WHERE workspace=? AND id=?
          AND status IN ('queued','fetching','parsing','evaluating','generating')`,[workspace,data.jobId]);
      }
      if (table === "monitor_alerts") {
        await db.query("DELETE FROM nimoros.notification_deliveries WHERE workspace=? AND alert_id=?", [workspace,record.id]);
      }
      await db.query(`DELETE FROM nimoros.${table} WHERE workspace=? AND id=?`,[workspace,record.id]);
    }
  }
  await db.query("DELETE FROM public.reports WHERE workspace=? AND id=?",args);
  // ZIP and import projects derive their names from the uploaded files.
  const project = String(row.project);
  if (project.startsWith("zip-project-") || project.startsWith("imported-project-")) {
    const edits = await db.query("SELECT data FROM nimoros.workspace_activity WHERE workspace=? AND data LIKE ?", [workspace,"%" + project + "%"]);
    const userEdited = edits.some(edit => {
      const event = JSON.parse(String(edit.data));
      return event.kind === "project-updated" && event.projectId === project;
    });
    if (!userEdited) await db.query(`DELETE FROM nimoros.projects WHERE workspace=? AND id=?
      AND NOT EXISTS(SELECT 1 FROM public.reports WHERE workspace=? AND project=?)
      AND NOT EXISTS(SELECT 1 FROM nimoros.policy_versions WHERE workspace=? AND project=?)`,
      [workspace,project,workspace,project,workspace,project]);
  }
  await db.query("UPDATE nimoros.workspaces SET revision=revision+1 WHERE id=?",[workspace]);
}

export function deleteReport(db: WorkspaceDatabase, workspace: string, reportId: string) {
  return db.transaction(workspace,true,tx => removeReport(tx,workspace,reportId));
}

export function deleteWorkspace(db: WorkspaceDatabase, workspace: string) {
  return db.transaction(workspace,true,async tx => {
    await tx.query("DELETE FROM nimoros.explorer_snapshots WHERE id IN (SELECT public_id FROM nimoros.explorer_owners WHERE workspace=?)",[workspace]);
    for (const table of ["explorer_previews","github_pr_checks","github_deliveries","github_bindings","github_bind_codes",
      "notification_deliveries","notification_channels","monitor_alerts","watch_subscriptions","installed_inventories",
      "inventory_devices","inventory_pairings","workspace_preferences","workspace_activity","scan_jobs",
      "access_baselines","finding_reviews","comparisons","policy_versions"]) {
      await tx.query(`DELETE FROM nimoros.${table} WHERE workspace=?`,[workspace]);
    }
    await tx.query("DELETE FROM public.reports WHERE workspace=?",[workspace]);
    await tx.query("DELETE FROM nimoros.projects WHERE workspace=?",[workspace]);
    // Accounts, sessions, ratings, keys, bookmarks and retention policies cascade.
    await tx.query("DELETE FROM nimoros.workspaces WHERE id=?",[workspace]);
  });
}

export async function runMaintenance(db = getWorkspaceDatabase(), now = Date.now()) {
  const iso = new Date(now).toISOString();
  await db.query("DELETE FROM nimoros.request_limits WHERE expires_at<=?",[now]);
  await db.query("DELETE FROM nimoros.team_invites WHERE expires_at<=?",[iso]);
  await db.query("DELETE FROM nimoros.workspace_sessions WHERE expires_at<=?",[iso]);
  await db.query("DELETE FROM nimoros.explorer_previews WHERE expires_at<=?",[iso]);
  let count = 0;
  // Opt-in only. A new or changed policy gives users one full period to reconsider.
  for (const days of allowedDays) {
    const cutoff = new Date(now-days*86_400_000).toISOString();
    const due = await db.query(`SELECT DISTINCT r.workspace FROM public.reports r
      JOIN nimoros.report_retention p ON p.workspace=r.workspace
      WHERE p.days=? AND p.enabled_at<=? AND r.created_at<=? LIMIT 20`,[days,cutoff,cutoff]);
    for (const row of due) {
      const workspace = String(row.workspace);
      await db.transaction(workspace,true,async tx => {
        const expired = await tx.query(`SELECT r.id FROM public.reports r JOIN nimoros.report_retention p ON p.workspace=r.workspace
          WHERE r.workspace=? AND p.days=? AND p.enabled_at<=? AND r.created_at<=? ORDER BY r.created_at LIMIT 10`,
          [workspace,days,cutoff,cutoff]);
        for (const report of expired) {
          await removeReport(tx,workspace,String(report.id));
          count++;
        }
      });
    }
  }
  return count;
}
