import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createPostgresClient } from "../lib/server/postgres-client.mjs";

// Always create an isolated cluster. Never use a configured application URL.
const dir = mkdtempSync(join(tmpdir(), "nimoros-pg-"));
const bin = name => process.env.NIMOROS_PG_BIN ? join(process.env.NIMOROS_PG_BIN, name) : name;
const data = join(dir, "data");
let started = false;
let client;
try {
  const pw = randomBytes(32).toString("hex");
  const pwfile = join(dir, "password");
  writeFileSync(pwfile, pw, { mode: 0o600 });
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  execFileSync(bin("initdb"), ["-D", data, "-U", "nimoros_test", "--auth=scram-sha-256",
    "--pwfile", pwfile, "--no-locale", "--encoding=UTF8"], { stdio: "pipe" });
  execFileSync(bin("pg_ctl"), ["-D", data, "-l", join(dir, "server.log"), "-o",
    `-p ${port} -h 127.0.0.1 -c unix_socket_directories=''`, "-w", "start"], { stdio: "pipe" });
  started = true;
  const connection = `postgresql://nimoros_test:${pw}@127.0.0.1:${port}/postgres`;
  const env = { ...process.env, DATABASE_URL: connection, DIRECT_URL: connection,
    NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "", NEXT_PUBLIC_SUPABASE_PUBLISABLE_KEY: "" };
  const migrate = (...options) => execFileSync(process.execPath, ["scripts/migrate-workspace.mjs", ...options], { env, stdio: "pipe" });
  assert.throws(() => migrate("--explorer-only"), /Install the workspace schema/);
  assert.throws(() => migrate("--ratings-only"), /Install the workspace schema/);
  assert.throws(() => migrate("--features-only"), /Install the workspace schema/);
  assert.throws(() => migrate("--features-only", "--explorer-only"), /Usage:/);
  assert.throws(() => migrate("--features-only", "--import-sqlite"), /Usage:/);
  assert.throws(() => migrate("--explorer-only", "--import-sqlite"), /Usage:/);
  assert.throws(() => migrate("--ratings-only", "--explorer-only"), /Usage:/);
  migrate();
  migrate("--launch-only");
  client = createPostgresClient(connection);
  const [{ relrowsecurity }] = await client`SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reports'::regclass`;
  assert.equal(relrowsecurity, true);
  const checkStorage = () => spawnSync(process.execPath, ["scripts/check-workspace-db.mjs"], { env, encoding: "utf8" });
  for (const table of ["explorer_snapshots", "explorer_facets", "explorer_owners", "explorer_previews"]) {
    await client`ALTER TABLE ${client("nimoros." + table)} RENAME TO pending_table`;
    const check = checkStorage();
    assert.equal(check.status, 1);
    assert.ok(check.stderr.includes("nimoros." + table), check.stderr);
    assert.match(check.stderr, /npm run db:migrate -- --explorer-only/);
    await client`ALTER TABLE nimoros.pending_table RENAME TO ${client(table)}`;
  }
  // Reproduce a workspace installed before Explorer in this disposable database.
  await client`DROP TABLE nimoros.explorer_previews, nimoros.explorer_facets, nimoros.explorer_owners, nimoros.explorer_snapshots`;
  assert.equal(checkStorage().status, 1);
  await client`CREATE ROLE anon`;
  await client`CREATE ROLE authenticated`;
  await client`CREATE ROLE explorer_reader`;
  await client`GRANT SELECT ON nimoros.projects TO anon`;
  await client`ALTER DEFAULT PRIVILEGES IN SCHEMA nimoros GRANT SELECT ON TABLES TO PUBLIC, anon, authenticated`;
  // Recreate the upgrade from an installation with no monitoring or inventory.
  await client`DROP TABLE nimoros.watch_subscriptions, nimoros.monitor_alerts, nimoros.notification_deliveries,
    nimoros.notification_channels, nimoros.inventory_devices, nimoros.inventory_pairings, nimoros.installed_inventories,
    nimoros.github_pr_checks, nimoros.github_bind_codes, nimoros.github_bindings, nimoros.github_deliveries`;
  const missingFeatures = checkStorage();
  assert.equal(missingFeatures.status, 1);
  assert.match(missingFeatures.stderr, /nimoros.watch_subscriptions/);
  assert.match(missingFeatures.stderr, /nimoros.monitor_alerts/);
  assert.match(missingFeatures.stderr, /npm run db:migrate -- --features-only/);
  migrate("--features-only");
  migrate("--features-only");
  const exposedFeatures = await client`SELECT c.relname FROM pg_roles r CROSS JOIN pg_class c
    WHERE c.relnamespace = 'nimoros'::regnamespace AND c.relkind = 'r'
    AND c.relname <> 'projects' AND r.rolname IN ('anon','authenticated','explorer_reader')
    AND has_table_privilege(r.oid,c.oid,'select')`;
  assert.equal(exposedFeatures.length, 0);
  assert.match(checkStorage().stderr, /npm run db:migrate -- --explorer-only/);
  migrate("--explorer-only");
  migrate("--explorer-only");
  // The disposable cluster simulates upgrading an installation without votes.
  await client`DROP TABLE nimoros.skill_ratings`;
  assert.match(checkStorage().stderr, /npm run db:migrate -- --ratings-only/);
  migrate("--ratings-only");
  migrate("--ratings-only");
  const [project] = await client`SELECT has_table_privilege('anon','nimoros.projects','select') AS preserved`;
  assert.equal(project.preserved, true);
  const visible = await client`SELECT r.rolname, c.relname FROM pg_roles r CROSS JOIN pg_class c
    WHERE c.relnamespace = 'nimoros'::regnamespace AND c.relkind = 'r'
      AND (starts_with(c.relname, 'explorer_') OR c.relname = 'skill_ratings')
      AND r.rolname IN ('anon','authenticated','explorer_reader') AND has_table_privilege(r.oid,c.oid,'select')`;
  assert.equal(visible.length, 0);
  const healthy = checkStorage();
  assert.equal(healthy.status, 0, healthy.stderr);
  const sqlite = join(dir, "previous.sqlite");
  const legacy = new DatabaseSync(sqlite);
  legacy.exec(`CREATE TABLE workspaces(id TEXT PRIMARY KEY, revision INTEGER);
    CREATE TABLE projects(workspace TEXT, id TEXT, data TEXT, policy TEXT);
    CREATE TABLE reports(workspace TEXT, id TEXT, project TEXT, created_at TEXT, data TEXT, decision TEXT);
    INSERT INTO workspaces VALUES('test-workspace', 7);
    INSERT INTO projects VALUES('test-workspace', 'p1', '{"name":"Fixture"}', NULL);
    INSERT INTO reports VALUES('test-workspace', 'r1', 'p1', '2026-01-01', '{}', NULL);`);
  legacy.close();
  migrate("--import-sqlite", sqlite);
  migrate("--import-sqlite", sqlite);
  assert.equal((await client`SELECT id FROM public.reports WHERE workspace = 'test-workspace'`).length, 1);
  assert.equal((await client`SELECT id FROM nimoros.reports WHERE workspace = 'test-workspace'`)[0].id, "r1");
  const { createJiti } = await import("jiti");
  const jiti = createJiti(import.meta.url);
  const { InstalledStore } = await jiti.import("../lib/server/installed-store.ts");
  const { createWorkspaceDatabase } = await jiti.import("../lib/server/workspace-database.ts");
  // This factory reads DATABASE_URL directly; the generated cluster has no production credentials.
  process.env.DATABASE_URL = connection;
  const database = createWorkspaceDatabase();
  try {
    const store = new InstalledStore(database);
    const { code } = await store.createPairing("test-workspace");
    const [a, b] = await Promise.allSettled([store.pair(code), store.pair(code)]);
    const successful = [a, b].filter(result => result.status === "fulfilled");
    assert.equal(successful.length, 1);
    const { token, deviceId } = successful[0].value;
    await store.sync(token, { kind: "nimoros-inventory", schemaVersion: 1, observedAt: new Date().toISOString(), skills: [] });
    assert.equal((await store.list("test-workspace")).observations.length, 1);
    await store.revoke("test-workspace", deviceId);
    await assert.rejects(store.verifyDeviceToken(token), { status: 401 });
    const { NotificationStore, enqueueNotifications } = await jiti.import("../lib/server/notifications.ts");
    const delivered = [];
    const notifications = new NotificationStore(database, randomBytes(32), async outgoing => {
      delivered.push(outgoing);
      return { status: 204 };
    });
    await notifications.configure("test-workspace", "telegram", { token: "123456:" + "x".repeat(30), chat: "-10101" });
    await database.transaction("test-workspace", true, tx => enqueueNotifications(tx, "test-workspace", "test-alert", "policy-violation"));
    await Promise.all([notifications.runOnce(), notifications.runOnce()]);
    assert.equal(delivered.length, 1);
    assert.equal((await notifications.settings("test-workspace")).deliveries[0].status, "sent");
    const { jobsContract } = await jiti.import("../lib/server/jobs-contract.ts");
    await jobsContract(database);
    const { launchContract } = await jiti.import("../lib/server/launch-contract.ts");
    await launchContract(database);
    const { workspaceIndexContract } = await jiti.import("../lib/server/workspace-index-contract.ts");
    await workspaceIndexContract(database);
    const { monitorContract } = await jiti.import("../lib/server/monitor-contract.ts");
    await monitorContract(database);
    const { GithubAppStore } = await jiti.import("../lib/server/github-app-store.ts");
    const github = new GithubAppStore(database, Date.now, {
      verify: async () => ({ repository: "fixture/demo", repositoryId: 709 }),
    });
    const bindingCode = (await github.code("test-workspace")).code;
    await github.bind(bindingCode, 11, "fixture/demo");
    await assert.rejects(github.bind(bindingCode, 11, "fixture/demo"), { status: 401 });
    assert.equal((await github.list("test-workspace")).bindings[0].repositoryId, 709);
    // Upgrade a populated SQLite release, then rerun the import twice.
    const { ExplorerStore } = await jiti.import("../lib/server/explorer-store.ts");
    const { SkillRatingStore } = await jiti.import("../lib/server/skill-ratings.ts");
    const skill = "fixture/demo/skills/report";
    const publicId = "pub-" + "3".repeat(32);
    const persisted = join(dir, "explorer.sqlite");
    const sqliteDb = createWorkspaceDatabase(persisted);
    try {
      await sqliteDb.query("INSERT INTO nimoros.workspaces(id,revision) VALUES(?,?)", ["test-workspace", 7]);
      await new SkillRatingStore(sqliteDb).set(skill, "test-workspace", 5);
      const fields = { repository: "https://github.com/fixture/demo", directory: "", commit: "e".repeat(40),
        scannedAt: "2026-01-01T00:00:00.000Z", severity: "info", coverage: "evaluated", permissions: [],
        credentialCategories: [], domains: [], evidence: [], limitations: [], analyzedFiles: 1,
        engine: "flowmead-static/1", ruleset: "multilanguage-access/1", publicRuleset: "nimoros-public/1" };
      await sqliteDb.query("INSERT INTO nimoros.explorer_snapshots VALUES(?,?,?,?,?,?,?,?,?)",
        [publicId, fields.repository, "", fields.commit, fields.scannedAt, fields.scannedAt, fields.severity, fields.coverage, JSON.stringify(fields)]);
      await sqliteDb.query("INSERT INTO nimoros.explorer_owners VALUES(?,?,?)", ["test-workspace","r1",publicId]);
      await sqliteDb.query("INSERT INTO nimoros.explorer_facets VALUES(?,?,?)", [publicId,"permission","external_api"]);
    } finally { await sqliteDb.close(); }
    migrate("--import-sqlite", persisted);
    migrate("--import-sqlite", persisted);
    migrate("--explorer-only");
    migrate("--ratings-only");
    const ratings = new SkillRatingStore(database);
    assert.deepEqual((await ratings.list([skill]))[skill], { average: 5, count: 1, mine: null });
    await database.query("INSERT INTO nimoros.workspaces(id) VALUES (?)", ["other-voter"]);
    assert.deepEqual(await ratings.set(skill, "other-voter", 2), { average: 3.5, count: 2, mine: 2 });
    assert.deepEqual(await ratings.set(skill, "test-workspace", 4), { average: 3, count: 2, mine: 4 });
    assert.deepEqual(await ratings.set(skill, "test-workspace", null), { average: 2, count: 1, mine: null });
    const explorer = new ExplorerStore(database);
    assert.equal((await explorer.snapshot(publicId)).engine, "nimoros-static/1");
    assert.equal((await explorer.search({ permission: "external_api" })).snapshots.some(s => s.id === publicId), true);
    assert.equal((await explorer.ownership("test-workspace", "r1")).id, publicId);
    await explorer.withdraw("test-workspace", publicId);
    assert.equal(await explorer.snapshot(publicId), null);
    assert.equal((await explorer.ownership("test-workspace", "r1")).id, null);
    const { explorerContract } = await jiti.import("../lib/server/explorer-contract.ts");
    await explorerContract(database);
  } finally { await database.close(); }
  // Round-trip only synthetic data and keep every credential out of process arguments.
  const backupDir = join(dir, "backups");
  const pgEnv = { ...env, PGHOST: "127.0.0.1", PGUSER: "nimoros_test", PGPASSWORD: pw, PGPORT: String(port),
    PGDATABASE: "postgres", NIMOROS_BACKUP_DIR: backupDir };
  execFileSync(process.execPath, ["scripts/backup.mjs"], { env: pgEnv, stdio: "pipe" });
  const archive = readdirSync(backupDir).find(name => name.endsWith(".dump"));
  assert.ok(archive);
  await client`CREATE DATABASE restore_test`;
  const restore = createPostgresClient(connection.replace(/postgres$/, "restore_test"));
  try {
    await restore`CREATE SCHEMA nimoros`;
    execFileSync(bin("pg_restore"), ["--no-privileges","--no-owner","--exit-on-error","--dbname=restore_test",join(backupDir,archive)], {env:pgEnv,stdio:"pipe"});
    const [saved] = await restore`SELECT COUNT(*) AS n FROM public.reports`;
    assert.equal(saved.n, (await client`SELECT COUNT(*) AS n FROM public.reports`)[0].n);
    assert.equal((await restore`SELECT 1 FROM nimoros.worker_heartbeats`).length,0);
    assert.equal((await restore`SELECT 1 FROM nimoros.workspace_sessions`).length,0);
    console.log("Isolated application backup and restore passed.");
  } finally { await restore.end({timeout: 2}); }
  console.log("Disposable PostgreSQL migrations, inventory, alerts, notifications, GitHub binding, ratings and explorer publication checks passed.");
} finally {
  await client?.end({ timeout: 2 });
  if (started) execFileSync(bin("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { stdio: "pipe" });
  rmSync(dir, { recursive: true, force: true });
}
