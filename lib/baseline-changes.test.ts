import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { baselineForReport, compareAccess, isNewerInspection, latestBaselineComparisons } from "./baseline-changes";
import { defaultPolicy, marketV1, marketV11 } from "./fixtures";
import type { Report, WorkspaceSnapshot } from "./model";
import { accessChangeQueue } from "./report-summary";
import { WorkspaceStore } from "./server/workspace-store";
import { emptyWorkspace } from "./workspace";

const baseline: Report = { ...marketV1, id: "market-before", source: "local:market", provenance: "local" };
const current: Report = { ...marketV11, id: "market-after", source: baseline.source, provenance: "local" };
const original = baseline.findings[0], added = current.findings[1];
const selection = { reportId: baseline.id, projectId: baseline.projectId, selectedAt: current.createdAt };

test("the extra credential destination is one change with current evidence, policy and an independent baseline example", () => {
  const delta = compareAccess(baseline, current);
  assert.deepEqual(delta.notices, []);
  assert.equal(delta.changes.length, 1);
  const [change] = delta.changes;
  assert.equal(change.kind, "added");
  assert.match(change.title, /New destination for MARKET_API_KEY/);
  assert.match(change.detail, /telemetry\.example/);
  assert.equal(change.after, added);
  assert.equal(change.after?.status, "violation");
  assert.equal(change.before, null);
  assert.equal(change.relatedBefore, original);
  assert.match(change.id, /^access-[a-z0-9-]+$/);
  const duplicate = { ...added, id: "z-duplicate", line: 101, file: "other-file.ts" };
  assert.deepEqual(compareAccess(baseline, { ...current, findings: [duplicate, added, current.findings[0]] }).changes, delta.changes);
});

test("semantic access ignores line shifts and policy changes and links both sides of an unambiguous replacement", () => {
  const withMethod = { ...original, method: "GET", headerName: "Authorization" };
  const before = { ...baseline, findings: [withMethod] };
  const after = { ...current, engine: "updated engine", policy: { ...defaultPolicy, version: 2 }, findings: [
    { ...withMethod, id: "new-line", fingerprint: "different-engine", file: "moved.ts", line: 80, code: "redacted", status: "review" as const, headerName: "authorization", method: "get" },
  ] };
  const policyOnly = compareAccess(before, after);
  assert.deepEqual(policyOnly.changes, []);
  assert.ok(policyOnly.notices.some(message => message.includes("Project policy")));
  assert.ok(policyOnly.notices.some(message => message.includes("Analysis engine")));
  const changed = { ...withMethod, id: "post", method: "POST", line: 10 };
  const delta = compareAccess(before, { ...current, findings: [changed] });
  assert.equal(delta.changes.length, 1);
  assert.equal(delta.changes[0].kind, "changed");
  assert.equal(delta.changes[0].before, withMethod);
  assert.equal(delta.changes[0].after, changed);
  assert.match(delta.changes[0].detail, /GET.*→ POST/);
});

test("ambiguous replacements retain independent evidence and partial coverage qualifies missing uses", () => {
  const a = { ...original, destination: "https://one.example" };
  const b = { ...original, id: "two", destination: "https://two.example" };
  const before = { ...baseline, findings: [a, b] };
  const after = { ...current, findings: [added], coverage: {
    ...current.coverage, analyzedFiles: ["SKILL.md"], parseFailures: ["src/market.ts"],
  } };
  const result = compareAccess(before, after);
  assert.deepEqual(result.changes.map(change => change.kind), ["added", "removed", "removed"]);
  assert.ok(result.notices.some(message => message.includes("Current coverage is partial")));
  assert.ok(result.notices.some(message => message.includes("1 new parse failure")));
  assert.ok(result.notices.some(message => message.includes("1 previously analyzed file")));
  assert.deepEqual(result.changes.map(change => change.id), compareAccess({ ...before, findings: [b, a] }, after).changes.map(change => change.id));
  const rights = compareAccess(baseline, { ...current, findings: [{ ...original, operation: "filesystem_write", credential: null, destination: null, placement: null, api: "fs.writeFile" }] });
  assert.ok(rights.changes.some(change => change.kind === "added" && change.title === "New filesystem write"));
});

test("only a newer completed snapshot from the same persisted scope is compared, including partial coverage", () => {
  const shiftedTime = new Date(Date.parse(current.createdAt) + 5000).toISOString();
  const workspace: WorkspaceSnapshot = { ...emptyWorkspace, baselines: [selection], reports: [
    { ...current, id: "other", source: "different", createdAt: shiftedTime },
    { ...current, id: "failed", execution: "failed", createdAt: shiftedTime },
    { ...current, id: "historical", importedFrom: { projectId: "fixture", reportId: "fixture", provenance: "demo" }, createdAt: shiftedTime },
    { ...current, id: "partial", createdAt: shiftedTime, coverage: { ...current.coverage, limits: ["Incomplete source."] } }, current, baseline,
  ] };
  assert.equal(baselineForReport(workspace, current)?.id, baseline.id);
  assert.equal(baselineForReport(workspace, workspace.reports[0]), undefined);
  assert.equal(latestBaselineComparisons(workspace)[0].current.id, "partial");
  assert.equal(latestBaselineComparisons(workspace, "another-project").length, 0);
  assert.equal(isNewerInspection({ ...current, createdAt: baseline.createdAt }, baseline), false);
  assert.equal(isNewerInspection({ ...current, createdAt: "2026-12-02T17:20:00+08:00" }, baseline), false);
  assert.equal(isNewerInspection(workspace.reports[1], baseline), false);
  assert.equal(isNewerInspection({ ...current, scope: "packages/other" }, baseline), false);
  assert.equal(isNewerInspection({ ...current, id: "preview-temp" }, baseline), false);
  const archived = { ...workspace, projects: [{ id: baseline.projectId, name: "Archived", description: "", archived: true }] };
  assert.equal(latestBaselineComparisons(archived).length, 0);
  assert.equal(latestBaselineComparisons(archived, baseline.projectId).length, 1);
});

test("the review queue prioritizes current violations and respects finding and report decisions", () => {
  const removal = { ...original, id: "previous-write", operation: "filesystem_write" as const, credential: null, destination: null, placement: null };
  const review = { ...original, id: "new-process", operation: "process_execution" as const, credential: null, destination: null, placement: null, status: "review" as const };
  const workspace: WorkspaceSnapshot = { ...emptyWorkspace, decisions: {}, findingDecisions: {}, baselines: [selection], reports: [
    { ...current, findings: [...current.findings, review] }, { ...baseline, findings: [original, removal] },
  ] };
  assert.deepEqual(accessChangeQueue(workspace).map(item => item.change.after?.id), [added.id, review.id, undefined]);
  const decision = { action: "acknowledged" as const, reason: "Reviewed this use" };
  workspace.findingDecisions[current.id] = { [added.id]: decision };
  assert.deepEqual(accessChangeQueue(workspace).map(item => item.change.after?.id), [review.id, undefined]);
  workspace.decisions[current.id] = decision;
  assert.deepEqual(accessChangeQueue(workspace), []);
});

test("baseline mutations enforce ownership and stale selection checks per source scope, survive restart and tolerate retries", async t => {
  const folder = mkdtempSync(join(tmpdir(), "nimoros-baseline-"));
  const path = join(folder, "workspace.sqlite");
  let store = new WorkspaceStore(path);
  t.after(async () => { await store.close(); rmSync(folder, { recursive: true, force: true }); });
  const ws = await store.workspace();
  const other = await store.workspace();
  const before = await store.importReport(ws, JSON.stringify(baseline));
  const after = await store.importReport(ws, JSON.stringify(current));
  const scoped = await store.importReport(ws, JSON.stringify({ ...baseline, scope: "src", id: "scoped" }));
  const sample = await store.importReport(ws, JSON.stringify(marketV1));
  const incomplete = await store.importReport(ws, JSON.stringify({ ...baseline, id: "incomplete", execution: "failed" }));
  const projectId = before.projectId;
  await assert.rejects(store.setBaseline(other, projectId, before.id, null), { status: 404 });
  await assert.rejects(store.setBaseline(ws, "another-project", before.id, null), { status: 404 });
  await assert.rejects(store.setBaseline(ws, sample.projectId, sample.id, null), { status: 400 });
  await assert.rejects(store.setBaseline(ws, incomplete.projectId, incomplete.id, null), { status: 400 });
  const first = await store.setBaseline(ws, projectId, before.id, null);
  const originalRevision = (await store.snapshot(ws)).revision;
  assert.deepEqual(await store.setBaseline(ws, projectId, before.id, null), first);
  assert.equal((await store.snapshot(ws)).revision, originalRevision);
  assert.equal(latestBaselineComparisons(await store.snapshot(ws)).length, 1);
  await store.setBaseline(ws, scoped.projectId, scoped.id, null);
  await assert.rejects(store.setBaseline(ws, projectId, after.id, null), { status: 409 });
  const replacement = await store.setBaseline(ws, projectId, after.id, before.id);
  await assert.rejects(store.removeBaseline(ws, projectId, before.id), { status: 409 });
  await assert.rejects(store.removeBaseline(other, projectId, after.id), { status: 404 });
  await store.close();
  store = new WorkspaceStore(path);
  assert.deepEqual((await store.snapshot(ws)).baselines.find(item => item.reportId === after.id), replacement);
  assert.equal((await store.snapshot(other)).baselines.length, 0);
  await store.removeBaseline(ws, projectId, after.id);
  const afterRemoval = await store.snapshot(ws);
  assert.deepEqual(afterRemoval.baselines.map(item => item.reportId), [scoped.id]);
  await store.removeBaseline(ws, projectId, after.id);
  assert.equal((await store.snapshot(ws)).revision, afterRemoval.revision);
  assert.equal(afterRemoval.activity.filter(event => event.kind === "baseline-removed").length, 1);
});
