import assert from "node:assert/strict";
import { test } from "node:test";
import { readLocalSource } from "../analysis/local";
import { exportJson } from "../export";
import { AccountStore } from "./auth";
import { scanRepository } from "./scan";
import { TeamStore } from "./team";
import { createWorkspaceDatabase } from "./workspace-database";
import { WorkspaceStore } from "./workspace-store";

test("one-use team invitations expire, cannot be self-claimed and can be cancelled", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  let now = Date.now();
  const store = new WorkspaceStore(db), team = new TeamStore(db, () => now);
  const owner = await store.workspace(), member = await store.workspace();
  await new AccountStore(db).signIn(owner, "one");
  await new AccountStore(db).signIn(member, "two");
  await assert.rejects(team.invite(owner, "Test", "owner"), { status: 400 });
  const invite = await team.invite(owner, "Test", "editor");
  assert.ok(!JSON.stringify(await db.query("SELECT * FROM nimoros.team_invites")).includes(invite.code));
  await assert.rejects(team.join(owner, invite.code), { status: 409 });
  assert.equal((await team.list(owner)).pending, 1);
  now += 15 * 60000;
  await assert.rejects(team.join(member, invite.code), { status: 409 });
  const cancelled = await team.invite(owner, "Test", "viewer");
  await team.change(owner, "cancel", undefined);
  await assert.rejects(team.join(member, cancelled.code), { status: 409 });
  const fresh = await team.invite(owner, "New", "editor");
  const id = await team.join(member, fresh.code);
  await team.change(member, "leave", id);
  assert.equal((await team.list(owner)).members.length, 0);
  await assert.rejects(team.reports(member, id, 1), { status: 404 });
});

test("team access isolates report types, hides credentials and restricts editors to finding-level reviews", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  const store = new WorkspaceStore(db), team = new TeamStore(db);
  const owner = await store.workspace(), member = await store.workspace(), other = await store.workspace();
  for (const id of [owner, member, other]) await new AccountStore(db).signIn(id, "account-" + id);
  const source = {
    ...readLocalSource("samples/market-reader/v1.1"), ref: "main", revision: "a".repeat(40),
    project: { id: "github-920", name: "example/client", description: "", repository: "https://github.com/example/client", ref: "main" },
  };
  const scan = scanRepository(source);
  const report = await store.saveInspection(owner, source, scan);
  const imported = await store.importReport(owner, exportJson(report));
  const zip = await store.saveZipInspection(owner, "private.zip", "f".repeat(64), scan);
  const invite = await team.invite(owner, "Review crew", "viewer");
  const id = await team.join(member, invite.code);
  await assert.rejects(team.join(other, invite.code), { status: 409 });
  const index = await team.list(member);
  assert.equal(index.joined[0].role, "viewer");
  const reports = await team.reports(member, id, 1);
  assert.deepEqual(reports.items.map(item => item.id), [report.id]);
  const detail = await team.detail(member, id, report.id);
  const json = JSON.stringify({ index, reports, detail });
  assert.ok(!json.includes(owner) && !json.includes(member));
  assert.doesNotMatch(json, /MARKET_API_KEY|api\.market|private\.zip|"policy"|"code"|credentialSource/);
  for (const r of [imported, zip]) await assert.rejects(team.detail(member, id, r.id), { status: 404 });
  await assert.rejects(team.detail(other, id, report.id), { status: 404 });
  const input = { id, reportId: report.id, findingId: detail.findings[0].id, action: "acknowledged", reason: "Reviewed evidence." };
  await assert.rejects(team.review(member, input), { status: 403 });
  await assert.rejects(team.change(member, "role", id, "editor"), { status: 404 });
  await team.change(owner, "role", id, "editor");
  await assert.rejects(team.review(member, { ...input, findingId: "" }), { status: 400 });
  await assert.rejects(team.review(member, { ...input, reportId: zip.id }), { status: 404 });
  await team.review(member, input);
  const state = await store.snapshot(owner);
  assert.equal(state.findingDecisions[report.id]?.[input.findingId]?.actor, "Team editor · Review crew");
  assert.equal(state.decisions[report.id], undefined);
  assert.equal((await store.snapshot(member)).reports.length, 0);
  await team.change(owner, "remove", id);
  await assert.rejects(team.review(member, input), { status: 404 });
  await assert.rejects(team.detail(member, id, report.id), { status: 404 });
});
