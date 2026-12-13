import assert from "node:assert/strict";
import { test } from "node:test";
import { SkillCommunityStore, parseSkillUpdate } from "./skill-community";
import { createWorkspaceDatabase } from "./workspace-database";
import { fetchCollection } from "./skill-directory";

const skill = "owner/skills/skills/Example";

test("bookmarks and concern reports are independent, editable, private and removed with their workspace", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  await db.query("INSERT INTO nimoros.workspaces (id) VALUES (?), (?)", ["first", "second"]);
  const store = new SkillCommunityStore(db);
  const save = { action: "bookmark", value: true } as const;
  assert.deepEqual(await store.update("first", skill, save), { [skill]: { bookmarked: true, reason: null } });
  await store.update("first", "Owner/Skills/skills/Example", save);
  await store.update("first", skill, { action: "report", value: "impersonation" });
  const preferences = await store.update("first", skill, { action: "report", value: "misleading_info" });
  assert.deepEqual(preferences, { [skill]: { bookmarked: true, reason: "misleading_info" } });
  assert.deepEqual(await store.list("second"), {});
  await store.update("second", skill, save);
  assert.deepEqual(await store.update("first", skill, { action: "bookmark", value: false }),
    { [skill]: { bookmarked: false, reason: "misleading_info" } });
  assert.deepEqual(await store.update("first", skill, { action: "report", value: null }), {});
  await store.update("second", skill, { action: "report", value: "unexpected_access" });
  await db.query("DELETE FROM nimoros.workspaces WHERE id = ?", ["second"]);
  assert.deepEqual(await store.list("second"), {});
  await assert.rejects(store.update("missing", skill, save));
  await assert.rejects(store.update("first", "owner/skills/../invalid", save), { status: 400 });
});

test("skill actions reject free text, inherited names and ambiguous values", () => {
  for (const data of [null, {}, { action: "report", value: "toString" }, { action: "report", value: "private note" },
    { action: "bookmark", value: "false" }, { action: "bookmark", value: null }, { action: "report", value: false }]) {
    assert.throws(() => parseSkillUpdate(data), { status: 400 });
  }
});

test("publisher verification requires a matching GitHub organization and never comes from skill metadata", async t => {
  const slug = "anthropics/skills";
  const owner = { id: 22, login: "anthropics", type: "Organization" };
  const metadata = { ...owner, is_verified: true };
  let organization: typeof metadata | undefined;
  const saved = { slug, repositoryId: 33, commit: "a".repeat(40), checkedAt: "2026-01-01", forks: 0, skills: [] };
  t.mock.method(globalThis, "fetch", async (input: RequestInfo) => {
    if (String(input).endsWith("/commits/main")) return Response.json({ sha: saved.commit, commit: { tree: { sha: "b".repeat(40) } } });
    if (String(input).endsWith(slug)) return Response.json({ full_name: slug, private: false, visibility: "public",
      id: 33, default_branch: "main", owner, organization });
    return Response.json({ skills: [] });
  });
  for (const value of [undefined, { ...metadata, id: 44 }, { ...metadata, login: "other" }, { ...metadata, is_verified: false }]) {
    organization = value;
    assert.equal((await fetchCollection(slug, saved)).publisherVerified, false);
  }
  organization = metadata;
  assert.equal((await fetchCollection(slug, saved)).publisherVerified, true);
});
