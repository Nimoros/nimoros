import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import nextEnv from "@next/env";
import { createPostgresClient } from "../lib/server/postgres-client.mjs";

const schema = new URL("../lib/server/postgres-schema.sql", import.meta.url);
const usage = "Usage: node scripts/migrate-workspace.mjs [--explorer-only | --features-only | --ratings-only | --launch-only | --import-sqlite [path]]";
const sourceColumns = {
  projects: "workspace, id, data, policy",
  reports: "workspace, id, project, created_at, data, decision",
  policy_versions: "workspace, project, version, data, saved_at",
  workspace_preferences: "workspace, data",
  workspace_activity: "workspace, created_at, data, id AS sqlite_id",
  scan_jobs: "workspace, id, status, updated_at, data",
  finding_reviews: "workspace, report, finding, data",
  comparisons: "workspace, id, data, created_at",
  access_baselines: "workspace, scope_key, report, selected_at",
  github_bindings: "workspace, id, installation_id, repository_id, data",
  github_deliveries: "delivery, workspace, received_at",
  github_pr_checks: "workspace, id, binding, status, created_at, NULL AS lease_until, NULL AS lease_token, attempts, due_at, data",
  watch_subscriptions: "workspace, id, paused, generation, due_at, NULL AS lease_until, NULL AS lease_token, data",
  monitor_alerts: "workspace, id, created_at, data",
  notification_channels: "workspace, kind, version, config, enabled, updated_at",
  notification_deliveries: "workspace, id, channel, alert_id, category, version, created_at, updated_at, status, attempts, due_at, lease, detail",
  inventory_devices: "workspace, id, token_hash, created_at, last_sync, revoked_at",
  installed_inventories: "workspace, device_id, observed_at, saved_at, data",
  skill_ratings: "skill, workspace, rating",
  workspace_accounts: "workspace, user_id, claimed_at",
  developer_keys: "workspace, id, token_hash, created_at",
  weekly_digests: "workspace, next_at",
  report_retention: "workspace, days, enabled_at",
  skill_bookmarks: "workspace, skill, created_at",
  community_reports: "workspace, skill, reason, created_at",
  // Pairing challenges expire in minutes. The new installation issues fresh codes.
};

class MigrationError extends Error {}

async function insertRows(tx, table, rows) {
  let inserted = 0;
  let batch = [];
  const target = table === "reports" ? "public.reports" : "nimoros." + table;
  async function flush() {
    const result = await tx`INSERT INTO ${tx(target)} ${tx(batch)} ON CONFLICT DO NOTHING`;
    inserted += result.count;
    batch = [];
  }
  for (const row of rows) {
    batch.push(row);
    if (batch.length === 20) await flush();
  }
  if (batch.length) await flush();
  return inserted;
}

async function importWorkspaces(sql, filename) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000; BEGIN");
    const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(row => row.name));
    if (!["workspaces", "projects", "reports"].every(table => tables.has(table))) {
      throw new MigrationError("The SQLite file does not contain the workspace, project and report tables.");
    }
    const version = db.prepare("PRAGMA user_version").get().user_version;
    const queries = Object.entries(sourceColumns).filter(([table]) => tables.has(table)).map(([table, columns]) => {
      const order = table === "workspace_activity" ? " ORDER BY id" : "";
      return [table, db.prepare(`SELECT ${columns} FROM ${table} WHERE workspace = ?${order}`)];
    });
    if (version < 2) {
      // Original installations stored policy history on project and report records.
      queries.push(["policy_versions", db.prepare(`SELECT workspace, id AS project, json_extract(policy, '$.version') AS version,
        policy AS data, NULL AS saved_at FROM projects WHERE workspace = ? AND policy IS NOT NULL`)]);
      queries.push(["policy_versions", db.prepare(`SELECT workspace, project, json_extract(data, '$.policy.version') AS version,
        json_extract(data, '$.policy') AS data, NULL AS saved_at FROM reports WHERE workspace = ?
        AND json_extract(data, '$.provenance') = 'repository' AND json_type(data, '$.policy') = 'object'`)]);
    }
    let workspaces = 0;
    let reports = 0;
    for (const workspace of db.prepare("SELECT id, revision FROM workspaces ORDER BY id").iterate()) {
      const result = await sql.begin(async tx => {
        await tx`SELECT pg_advisory_xact_lock(hashtextextended(${workspace.id}, 0))`;
        const added = await tx`INSERT INTO nimoros.workspaces ${tx(workspace)} ON CONFLICT (id) DO NOTHING`;
        let copied = 0;
        let copiedReports = 0;
        if (tables.has("explorer_owners") && tables.has("explorer_snapshots") && tables.has("explorer_facets")) {
          // Anonymous snapshots and facets deliberately have no workspace column.
          const snapshots = db.prepare("SELECT s.* FROM explorer_snapshots s JOIN explorer_owners o ON o.public_id=s.id WHERE o.workspace=?");
          const owners = db.prepare("SELECT * FROM explorer_owners WHERE workspace=?");
          const facets = db.prepare("SELECT f.* FROM explorer_facets f JOIN explorer_owners o ON o.public_id=f.snapshot WHERE o.workspace=?");
          copied += await insertRows(tx,"explorer_snapshots",snapshots.iterate(workspace.id));
          copied += await insertRows(tx,"explorer_owners",owners.iterate(workspace.id));
          copied += await insertRows(tx,"explorer_facets",facets.iterate(workspace.id));
        }
        for (const [table, statement] of queries) {
          const count = await insertRows(tx, table, statement.iterate(workspace.id));
          copied += count;
          if (table === "reports") copiedReports += count;
        }
        // A unique identity may already own another workspace in the destination.
        // Never silently import a claimed account as a cookie-only guest.
        if (tables.has("workspace_accounts")) {
          const account = db.prepare("SELECT user_id FROM workspace_accounts WHERE workspace=?").get(workspace.id);
          const [destination] = await tx`SELECT user_id FROM nimoros.workspace_accounts WHERE workspace=${workspace.id}`;
          if (account?.user_id !== destination?.user_id) throw new MigrationError("Workspace owner conflict. Resolve account ownership before importing.");
        }
        if (!added.count && copied) {
          await tx`UPDATE nimoros.workspaces SET revision = greatest(revision + 1, ${workspace.revision})
            WHERE id = ${workspace.id}`;
        }
        return { workspaces: added.count, reports: copiedReports };
      });
      workspaces += result.workspaces;
      reports += result.reports;
    }
    if (tables.has("team_members")) {
      const memberships = db.prepare("SELECT workspace, member, id, label, role FROM team_members");
      await sql.begin(async tx => { await insertRows(tx, "team_members", memberships.iterate()); });
    }
    console.log(`SQLite import complete. Added ${workspaces} workspaces and ${reports} reports.`);
  } finally {
    db.close();
  }
}

async function migrate() {
  const { values, positionals } = parseArgs({
    options: { "launch-only": { type: "boolean" }, "explorer-only": { type: "boolean" }, "features-only": { type: "boolean" }, "ratings-only": { type: "boolean" },
      "import-sqlite": { type: "boolean" }, help: { type: "boolean" } }, allowPositionals: true,
  });
  if (values.help) { console.log(usage); return; }
  const sections = ["explorer-only", "features-only", "ratings-only", "launch-only"].filter(name => values[name]);
  const partial = sections[0];
  if (sections.length > 1 || (partial && values["import-sqlite"])) throw new MigrationError(usage);
  if (positionals.length > (values["import-sqlite"] ? 1 : 0)) throw new MigrationError(usage);
  nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development", { info() {}, error() {} });
  const connection = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!connection) throw new MigrationError("Set DIRECT_URL or DATABASE_URL before migrating.");
  const sql = createPostgresClient(connection, 1);
  try {
    const ddl = await readFile(schema, "utf8");
    await sql.begin(async tx => {
      await tx`SELECT pg_advisory_xact_lock(hashtextextended('nimoros.schema', 0))`;
      if (partial) {
        const [base] = await tx`SELECT to_regclass('nimoros.workspaces') IS NOT NULL AS installed`;
        if (!base.installed) throw new MigrationError("Install the workspace schema with npm run db:migrate before applying a partial migration.");
        const section = new RegExp(`^-- BEGIN ${partial} migration\\r?\\n([\\s\\S]*?)^-- END ${partial} migration\\r?$`, "m").exec(ddl);
        if (!section) throw new MigrationError(`The ${partial} schema definition is missing.`);
        await tx`SET LOCAL lock_timeout = '5s'`;
        await tx.unsafe(section[1]).simple();
      } else {
        await tx.unsafe(ddl).simple();
      }
    });
    console.log(partial === "launch-only" ? "PostgreSQL launch tables are ready." :
      partial === "features-only" ? "PostgreSQL inventory, monitoring, notification and GitHub tables are ready." :
      partial === "ratings-only" ? "PostgreSQL skill ratings are ready." :
      partial === "explorer-only" ? "PostgreSQL public explorer schema is ready." : "PostgreSQL workspace schema is ready.");
    if (values["import-sqlite"]) {
      const filename = resolve(positionals[0] || process.env.FLOWMEAD_DB_PATH || ".flowmead/workspace.sqlite");
      await importWorkspaces(sql, filename);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

try {
  await migrate();
} catch (error) {
  if (error instanceof MigrationError) console.error(error.message);
  else if (error.code?.startsWith("ERR_PARSE_ARGS")) console.error(usage);
  else if (error.code === "NM001") console.error("Migration stopped. An existing relation already occupies public.reports. No schema changes were committed.");
  else if (error.code === "NM002") console.error("Migration stopped. The existing nimoros.reports relation does not match the workspace schema. No schema changes were committed.");
  else {
    const code = /^[A-Z0-9_]{2,48}$/.test(error.code ?? "") ? ` (${error.code})` : "";
    console.error(`Workspace migration failed${code}. Check the database connection, schema privileges and SQLite source, then retry.`);
  }
  process.exitCode = 1;
}
