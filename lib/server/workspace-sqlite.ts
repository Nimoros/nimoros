import { launchSchema } from "./launch-schema";
import { explorerSchema } from "./explorer-schema";
import { githubAppSchema } from "./github-app-schema";
import { monitorTables } from "./monitor-schema";
import { notificationSQLiteSchema } from "./notification-schema";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { transactionConnection, type WorkspaceDatabase } from "./workspace-database";

// Each SQLite file has a single writer. Queue entire async transactions so another
// request cannot use the same connection between a write and its commit.
const queues = new Map<string | symbol, Promise<void>>();

export function openSqliteWorkspace(filename: string): WorkspaceDatabase {
  if (filename !== ":memory:") {
    mkdirSync(dirname(resolve(filename)), { recursive: true, mode: 0o700 });
    closeSync(openSync(filename, "a", 0o600));
  }
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS projects (
      workspace TEXT NOT NULL REFERENCES workspaces(id), id TEXT NOT NULL, data TEXT NOT NULL, policy TEXT,
      PRIMARY KEY (workspace, id)
    );
    CREATE TABLE IF NOT EXISTS reports (
      workspace TEXT NOT NULL, id TEXT NOT NULL, project TEXT NOT NULL, created_at TEXT NOT NULL, data TEXT NOT NULL, decision TEXT,
      PRIMARY KEY (workspace, id), FOREIGN KEY (workspace, project) REFERENCES projects(workspace, id)
    );
    CREATE INDEX IF NOT EXISTS reports_by_date ON reports(workspace, created_at DESC);
    CREATE TABLE IF NOT EXISTS policy_versions (
      workspace TEXT NOT NULL, project TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, saved_at TEXT,
      PRIMARY KEY (workspace, project, version), FOREIGN KEY (workspace, project) REFERENCES projects(workspace, id)
    );
    CREATE TABLE IF NOT EXISTS workspace_preferences (workspace TEXT PRIMARY KEY REFERENCES workspaces(id), data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace_activity (
      id INTEGER PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id), created_at TEXT NOT NULL, data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS workspace_activity_date ON workspace_activity(workspace, created_at DESC, id DESC);
    CREATE TABLE IF NOT EXISTS scan_jobs (
      workspace TEXT NOT NULL REFERENCES workspaces(id), id TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL,
      data TEXT NOT NULL, PRIMARY KEY (workspace, id)
    );
    CREATE INDEX IF NOT EXISTS scan_jobs_date ON scan_jobs(workspace, updated_at DESC);
    CREATE TABLE IF NOT EXISTS finding_reviews (
      workspace TEXT NOT NULL, report TEXT NOT NULL, finding TEXT NOT NULL, data TEXT NOT NULL,
      PRIMARY KEY (workspace, report, finding), FOREIGN KEY (workspace, report) REFERENCES reports(workspace, id)
    );
    CREATE TABLE IF NOT EXISTS comparisons (
      workspace TEXT NOT NULL REFERENCES workspaces(id), id TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY (workspace, id)
    );
    CREATE TABLE IF NOT EXISTS access_baselines (
      workspace TEXT NOT NULL, scope_key TEXT NOT NULL, report TEXT NOT NULL, selected_at TEXT NOT NULL,
      PRIMARY KEY (workspace, scope_key), FOREIGN KEY (workspace, report) REFERENCES reports(workspace, id)
    );
  `);
  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) < 2) {
    try {
      db.exec(`BEGIN IMMEDIATE;
        INSERT OR IGNORE INTO policy_versions (workspace, project, version, data)
          SELECT workspace, id, json_extract(policy, '$.version'), policy FROM projects WHERE policy IS NOT NULL;
        INSERT OR IGNORE INTO policy_versions (workspace, project, version, data)
          SELECT workspace, project, json_extract(data, '$.policy.version'), json_extract(data, '$.policy') FROM reports
          WHERE json_extract(data, '$.provenance') = 'repository' AND json_type(data, '$.policy') = 'object';
        PRAGMA user_version = 2;
        COMMIT;`);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) < 3) {
    try {
      db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS inventory_pairings (
          workspace TEXT PRIMARY KEY REFERENCES workspaces(id),
          code_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS inventory_devices (
          workspace TEXT NOT NULL REFERENCES workspaces(id),
          id TEXT NOT NULL, token_hash TEXT UNIQUE, created_at TEXT NOT NULL,
          last_sync TEXT, revoked_at TEXT, PRIMARY KEY (workspace, id)
        );
        CREATE TABLE IF NOT EXISTS installed_inventories (
          workspace TEXT NOT NULL REFERENCES workspaces(id),
          device_id TEXT NOT NULL, observed_at TEXT NOT NULL, saved_at TEXT NOT NULL, data TEXT NOT NULL,
          PRIMARY KEY (workspace, device_id)
        );
        CREATE INDEX IF NOT EXISTS inventory_sync_date ON installed_inventories(workspace, saved_at DESC);
        PRAGMA user_version = 3;
        COMMIT;`);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) < 4) {
    try {
      db.exec("BEGIN IMMEDIATE;" + monitorTables + notificationSQLiteSchema + " PRAGMA user_version=4; COMMIT;");
    } catch (error) { db.close(); throw error; }
  }

  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) < 5) {
    try { db.exec("BEGIN IMMEDIATE;" + githubAppSchema + " PRAGMA user_version=5; COMMIT;"); }
    catch (error) { db.close(); throw error; }
  }

  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) < 6) {
    try { db.exec("BEGIN IMMEDIATE;" + explorerSchema + " PRAGMA user_version=6; COMMIT;"); }
    catch (error) { db.close(); throw error; }
  }

  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) < 7) {
    try {
      db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS skill_ratings (
          skill TEXT NOT NULL,
          workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          rating INTEGER NOT NULL CHECK (rating IN (1, 2, 3, 4, 5)),
          PRIMARY KEY (skill, workspace)
        );
        CREATE INDEX IF NOT EXISTS skill_ratings_workspace ON skill_ratings(workspace);
        PRAGMA user_version = 7;
        COMMIT;`);
    } catch (error) { db.close(); throw error; }
  }

  if (Number(db.prepare("PRAGMA user_version").get()?.user_version) < 8) {
    try { db.exec("BEGIN IMMEDIATE;" + launchSchema + " PRAGMA user_version=8; COMMIT;"); }
    catch (error) { db.close(); throw error; }
  }

  const key = filename === ":memory:" ? Symbol() : resolve(filename);
  function queued<T>(work: () => T | Promise<T>): Promise<T> {
    const result = (queues.get(key) ?? Promise.resolve()).then(work);
    const tail = result.then(() => {}, () => {});
    queues.set(key, tail);
    void tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
    return result;
  }

  const scoped = transactionConnection(async <T extends Record<string, unknown>>(sql: string, params: readonly (string | number | null)[] = []) =>
    db.prepare(sql.replaceAll("nimoros.", "main.").replaceAll("public.reports", "main.reports")).all(...params) as T[]);
  return {
    query: (sql, params) => queued(() => scoped.query(sql, params)),
    transaction: (_workspace, write, work) => queued(async () => {
      db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
      try {
        const result = await work(scoped);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }),
    close: () => queued(() => db.close()),
  };
}
