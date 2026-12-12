import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { InstalledStore } from "../server/installed-store";
import { createWorkspaceDatabase } from "../server/workspace-database";
import { WorkspaceStore } from "../server/workspace-store";
import { parseInventory } from "./inventory";

const when = "2026-01-03T12:00:00.000Z";
const input = {
  schemaVersion: 1, kind: "nimoros-inventory", observedAt: when,
  skills: [{ id: "local-fixture", name: "Reader", agents: ["Local"], scope: "explicit", digest: "a".repeat(64),
    integrity: "matches", observedAt: when, coverage: "partial", findings: [{ operation: "external_api", file: "src/index.ts", line: 7 }] }],
};

test("inventory preview and sync only admit labeled local facts and safe relative evidence", () => {
  const privateText = "dummy-credential-for-this-test";
  const source = { ...input, computerUser: "fixture-user", skills: [{ ...input.skills[0], env: { TOKEN: privateText },
    findings: [{ ...input.skills[0].findings[0], code: privateText, token: privateText }], approval: true, absolutePath: "/Users/fixture-user/skills" }] };
  const clean = parseInventory(source);
  assert.deepEqual(clean, input);
  assert.doesNotMatch(JSON.stringify(clean), /fixture-user|dummy-credential|absolutePath|approval/);
  for (const file of ["/tmp/secret", "C:\\Users\\fixture\\skills", "../credential", ".env", "root/private", "src/.ssh/id"]) {
    assert.throws(() => parseInventory({ ...input, skills: [{ ...input.skills[0], findings: [{ operation: "external_api", file, line: 1 }] }] }));
  }
  assert.throws(() => parseInventory({ ...input, kind: "report" }));
  assert.throws(() => parseInventory({ ...input, skills: [input.skills[0], input.skills[0]] }));
});

test("inventory device lifecycle enforces expiry, atomic use, revocation, freshness, tenant scope and import trust", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  const workspace = new WorkspaceStore(db);
  const first = await workspace.workspace();
  const second = await workspace.workspace();
  let clock = Date.parse(when);
  const store = new InstalledStore(db, () => clock);
  const expired = await store.createPairing(first);
  clock += 6 * 60_000;
  await assert.rejects(store.pair(expired.code), /expired/);
  const { code } = await store.createPairing(first);
  const attempts = await Promise.allSettled([store.pair(code), store.pair(code)]);
  assert.equal(attempts.filter(a => a.status === "rejected").length, 1);
  const paired = attempts.find(a => a.status === "fulfilled")!.value;
  assert.doesNotMatch(JSON.stringify(await store.list(first)), /nd_|code_hash|token_hash/);
  assert.deepEqual(await store.verifyDeviceToken(paired.token), { workspace: first, deviceId: paired.deviceId });
  await store.sync(paired.token, input);
  const earlier = { ...input, observedAt: new Date(Date.parse(when) - 1000).toISOString(), skills: [] };
  await assert.rejects(store.sync(paired.token, earlier), /observation/);
  await store.sync(paired.token, input); // Retry of the same observation is idempotent.
  assert.equal((await store.list(first)).observations[0].inventory.skills[0].integrity, "matches");
  await store.saveImport(first, input);
  const result = await store.list(first);
  assert.equal(result.observations.find(x => x.deviceId === "import")!.inventory.skills[0].integrity, "unverified");
  assert.deepEqual((await workspace.snapshot(first)).baselines, []);
  assert.deepEqual((await store.list(second)).observations, []);
  await assert.rejects(store.revoke(second, paired.deviceId), /unavailable/);
  await store.revoke(first, paired.deviceId);
  await assert.rejects(store.sync(paired.token, input), /disconnected/);
  await assert.rejects(store.verifyDeviceToken(paired.token), /disconnected/);
});

test("populated SQLite V2 upgrades through schema 6, reopens, and retains workspace observations", async t => {
  const dir = mkdtempSync(join(tmpdir(), "nimoros-inventory-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const filename = join(dir, "workspace.sqlite");
  const legacy = new DatabaseSync(filename);
  legacy.exec("CREATE TABLE workspaces(id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0); PRAGMA user_version = 2;");
  const id = "b".repeat(64);
  legacy.prepare("INSERT INTO workspaces(id, revision) VALUES(?, 7)").run(id);
  legacy.close();
  const db = createWorkspaceDatabase(filename);
  const store = new InstalledStore(db);
  await store.saveImport(id, input);
  await db.close();
  const reopened = createWorkspaceDatabase(filename);
  t.after(() => reopened.close());
  const [version] = await reopened.query("PRAGMA user_version");
  assert.ok(Number(version.user_version) >= 6);
  const tables = await reopened.query("SELECT name FROM sqlite_schema WHERE type='table'");
  for (const name of ["inventory_devices", "watch_subscriptions", "monitor_alerts", "notification_deliveries", "github_pr_checks", "explorer_snapshots"]) {
    assert.ok(tables.some(table => table.name === name), name);
  }
  assert.equal((await new WorkspaceStore(reopened).snapshot(id)).revision, 7);
  assert.equal((await new InstalledStore(reopened).list(id)).observations[0].inventory.skills[0].name, "Reader");
});
