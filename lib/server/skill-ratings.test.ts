import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { SkillRatingStore } from "./skill-ratings";
import { createWorkspaceDatabase } from "./workspace-database";

const skill = "owner/skills/skills/Report";
const empty = { average: null, count: 0, mine: null };

test("workspace ratings are editable, removable and private apart from public aggregates", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  await db.query("INSERT INTO nimoros.workspaces (id) VALUES (?), (?)", ["first", "second"]);
  const store = new SkillRatingStore(db);
  assert.deepEqual(await store.list([]), {});
  assert.deepEqual((await store.list([skill]))[skill], empty);
  await store.set(skill, "first", 2);
  const alias = "Owner/Skills/skills/Report";
  assert.deepEqual(await store.set(alias, "first", 5), { average: 5, count: 1, mine: 5 });
  assert.deepEqual(await store.set(skill, "second", 4), { average: 4.5, count: 2, mine: 4 });
  assert.deepEqual(await store.list([skill]), { [skill]: { average: 4.5, count: 2, mine: null } });
  const own = await store.list([skill, alias, skill.toLowerCase(), "other/skills/skills/Report"], "first");
  assert.deepEqual(own[skill], { average: 4.5, count: 2, mine: 5 });
  assert.deepEqual(own[alias], own[skill]);
  assert.deepEqual(own[skill.toLowerCase()], empty);
  assert.deepEqual(own["other/skills/skills/Report"], empty);
  assert.deepEqual(await store.set(skill, "first", null), { average: 4, count: 1, mine: null });
  assert.deepEqual(await store.set(skill, "second", null), empty);
  assert.deepEqual(await store.set(skill, "second", null), empty);
});

test("skill ratings reject invalid scores, unsafe paths and unknown workspaces", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  const store = new SkillRatingStore(db);
  await db.query("INSERT INTO nimoros.workspaces (id) VALUES (?)", ["existing"]);
  for (const score of [0, -1, 6, 1.5, NaN, Infinity, "4" as unknown as number]) {
    await assert.rejects(store.set(skill, "existing", score), { status: 400 });
  }
  for (const key of ["", "name", "owner/repo/../file", "owner/repo//folder", "https://github.com/owner/repo"]) {
    await assert.rejects(store.set(key, "existing", 1), { status: 400 });
  }
  await assert.rejects(store.set(skill, "unknown", 5));
  await assert.rejects(db.query("INSERT INTO nimoros.skill_ratings VALUES (?, ?, ?)", [skill, "existing", 2.5]));
  assert.deepEqual((await store.list([skill]))[skill], empty);
});

test("SQLite upgrades a populated version 6 workspace and retains ratings after reopen", async t => {
  const dir = mkdtempSync(join(tmpdir(), "nimoros-ratings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const filename = join(dir, "workspace.sqlite");
  const legacy = new DatabaseSync(filename);
  legacy.exec(`CREATE TABLE workspaces (id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0);
    INSERT INTO workspaces VALUES ('existing', 11);
    PRAGMA user_version = 6;`);
  legacy.close();
  const db = createWorkspaceDatabase(filename);
  try {
    const store = new SkillRatingStore(db);
    await Promise.all([store.set(skill, "existing", 3), store.set(skill, "existing", 5)]);
  } finally { await db.close(); }
  const reopened = createWorkspaceDatabase(filename);
  try {
    const [workspace] = await reopened.query("SELECT revision FROM nimoros.workspaces WHERE id = ?", ["existing"]);
    assert.equal(workspace.revision, 11);
    const store = new SkillRatingStore(reopened);
    const keys = [...Array.from({ length: 500 }, (_, i) => `owner/skills/skills/${i}`), skill];
    const ratings = await store.list(keys, "existing");
    assert.equal(Object.keys(ratings).length, keys.length);
    assert.deepEqual(ratings[skill], { average: 5, count: 1, mine: 5 });
  } finally { await reopened.close(); }
});
