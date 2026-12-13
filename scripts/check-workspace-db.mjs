import nextEnv from "@next/env";
import { createPostgresClient } from "../lib/server/postgres-client.mjs";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development", { info() {}, error() {} });

class ConfigurationError extends Error {}

async function checkDatabase() {
  const { DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL } = process.env;
  if (!DATABASE_URL) throw new ConfigurationError("Set DATABASE_URL before checking storage.");
  const sql = createPostgresClient(DATABASE_URL, 1);
  try {
    const [table] = await sql`SELECT relkind, relrowsecurity FROM pg_class WHERE oid = to_regclass('public.reports')`;
    if (table?.relkind !== "r") throw new ConfigurationError("Table public.reports is missing. Run npm run db:migrate.");
    if (!table.relrowsecurity) throw new ConfigurationError("Enable row-level security on public.reports.");
    await sql`SELECT id FROM public.reports LIMIT 0`;
    const missingFeatures = await sql`SELECT required.name FROM (VALUES
        ('nimoros.watch_subscriptions'), ('nimoros.monitor_alerts'),
        ('nimoros.notification_channels'), ('nimoros.notification_deliveries'),
        ('nimoros.inventory_pairings'), ('nimoros.inventory_devices'), ('nimoros.installed_inventories'),
        ('nimoros.github_bind_codes'), ('nimoros.github_bindings'), ('nimoros.github_deliveries'), ('nimoros.github_pr_checks')
      ) AS required(name)
      WHERE NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass(required.name) AND relkind = 'r')
      ORDER BY required.name`;
    if (missingFeatures.length) {
      throw new ConfigurationError(`Missing workspace tables: ${missingFeatures.map(row => row.name).join(", ")}. Run npm run db:migrate -- --features-only.`);
    }
    // Verify that the runtime role can read the columns used by GET /api/monitoring.
    await sql`SELECT workspace, id, paused, generation, due_at, lease_until, lease_token, data FROM nimoros.watch_subscriptions LIMIT 0`;
    await sql`SELECT workspace, id, created_at, data FROM nimoros.monitor_alerts LIMIT 0`;
    const missing = await sql`SELECT required.name FROM (VALUES
        ('nimoros.explorer_snapshots'), ('nimoros.explorer_facets'),
        ('nimoros.explorer_owners'), ('nimoros.explorer_previews')
      ) AS required(name)
      WHERE NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass(required.name) AND relkind = 'r')
      ORDER BY required.name`;
    if (missing.length) {
      throw new ConfigurationError(`Missing public explorer tables: ${missing.map(row => row.name).join(", ")}. Run npm run db:migrate -- --explorer-only.`);
    }
    const [ratings] = await sql`SELECT relkind FROM pg_class WHERE oid = to_regclass('nimoros.skill_ratings')`;
    if (ratings?.relkind !== "r") {
      throw new ConfigurationError("Table nimoros.skill_ratings is missing. Run npm run db:migrate -- --ratings-only.");
    }
    await sql`SELECT skill, workspace, rating FROM nimoros.skill_ratings LIMIT 0`;
    const missingLaunch = await sql`SELECT name FROM (VALUES ('nimoros.workspace_accounts'), ('nimoros.workspace_sessions'), ('nimoros.inspection_runs'), ('nimoros.worker_heartbeats'), ('nimoros.weekly_digests'), ('nimoros.team_members'), ('nimoros.team_invites'), ('nimoros.request_limits'), ('nimoros.report_retention'), ('nimoros.skill_bookmarks'), ('nimoros.community_reports'), ('nimoros.developer_keys')) AS tables(name)
      WHERE to_regclass(name) IS NULL`;
    if (missingLaunch.length) throw new ConfigurationError("Missing launch tables. Run npm run db:migrate -- --launch-only.");
    const exposed = await sql`SELECT 1 FROM pg_roles r
      CROSS JOIN (VALUES ('public', 'public.reports'), ('nimoros', 'nimoros.reports'),
        ('nimoros', 'nimoros.skill_ratings'), ('nimoros','nimoros.workspace_accounts'), ('nimoros','nimoros.workspace_sessions'), ('nimoros','nimoros.inspection_runs'), ('nimoros','nimoros.worker_heartbeats'), ('nimoros','nimoros.team_members'), ('nimoros','nimoros.team_invites'), ('nimoros','nimoros.weekly_digests'), ('nimoros','nimoros.request_limits'), ('nimoros','nimoros.report_retention'), ('nimoros','nimoros.skill_bookmarks'), ('nimoros','nimoros.community_reports'), ('nimoros','nimoros.developer_keys')) AS target(schema_name, relation)
      WHERE r.rolname IN ('anon', 'authenticated') AND has_schema_privilege(r.oid, target.schema_name, 'usage')
      AND (has_table_privilege(r.oid, target.relation, 'select,insert,update,delete,truncate,references,trigger')
        OR has_any_column_privilege(r.oid, target.relation, 'select,insert,update,references'))`;
    if (exposed.length) throw new ConfigurationError("Public API roles have workspace report or rating privileges. Check table and schema permissions.");
    console.log("Verified Table Editor → public → reports, row-level security, and workspace permissions.");
    console.log("Verified public explorer tables and skill ratings.");
    console.log("Verified inventory, monitoring, notification and GitHub tables and monitoring read access.");
  } finally {
    await sql.end({ timeout: 5 });
  }

  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISABLE_KEY;
  if (!NEXT_PUBLIC_SUPABASE_URL && !key) return;
  if (!NEXT_PUBLIC_SUPABASE_URL || !key) throw new ConfigurationError("Set both the Supabase URL and publishable key.");
  const endpoint = new URL("/auth/v1/settings", NEXT_PUBLIC_SUPABASE_URL);
  if (endpoint.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)) {
    throw new ConfigurationError("Use HTTPS for the hosted Supabase API.");
  }
  const response = await fetch(endpoint, { headers: { apikey: key }, redirect: "error", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new ConfigurationError("Supabase rejected the public API configuration (HTTP " + response.status + ").");
  console.log("Supabase URL and publishable key verified.");
}

try {
  await checkDatabase();
} catch (error) {
  // Connection and URL parsing errors can contain credentials. Print only our own checks or a code.
  if (error instanceof ConfigurationError) console.error(error.message);
  else console.error("Workspace database check failed" + (/^[A-Z0-9_]{2,48}$/.test(error.code || "") ? " (" + error.code + ")." : "."));
  process.exitCode = 1;
}
