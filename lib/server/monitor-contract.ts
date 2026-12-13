// Integration contract shared by the isolated SQLite and PostgreSQL test runners.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readLocalSource } from "../analysis/local";
import type { Inventory } from "../installed/inventory";
import { parsePolicy } from "../validation";
import { WorkspaceStore } from "./workspace-store";
import type { WorkspaceDatabase } from "./workspace-database";
import { MonitorStore } from "./monitor-store";
import { recordIntegrityAlerts } from "./monitor-alerts";
import { scanRepository } from "./scan";
import type { RepositorySource } from "./github";

export async function monitorContract(db: WorkspaceDatabase, independent: WorkspaceDatabase = db) {
  const workspaceStore = new WorkspaceStore(db);
  const workspace = await workspaceStore.workspace(), other = await workspaceStore.workspace();
  const project = { id: "github-801", name: "fixture/reader", repository: "https://github.com/fixture/reader", ref: "main", description: "Synthetic provider fixture" };
  const first = "1".repeat(40), second = "2".repeat(40), third = "3".repeat(40);
  const before: RepositorySource = { ...readLocalSource(resolve("samples/market-reader/v1")), project, ref: "stable", revision: first, scope: "" };
  const after: RepositorySource = { ...readLocalSource(resolve("samples/market-reader/v1.1")), project, ref: "stable", revision: second, scope: "" };
  await workspaceStore.createProject(workspace, project);
  const initial = parsePolicy(readFileSync(resolve("samples/market-reader/policy.json"), "utf8"));
  const policy = await workspaceStore.savePolicy(workspace, project.id, initial);
  const baseline = await workspaceStore.saveInspection(workspace, before, scanRepository(before), policy.version);
  let target = second, scans = 0, unavailable = false, now = Date.now();
  let hold: Promise<void> | null = null;
  let reached: (() => void) | null = null;
  const provider = {
    resolve: async () => {
      if (unavailable) throw new Error("fixture timeout");
      return { project, repository: project.repository, ref: "stable", revision: target };
    },
    download: async ({ revision }: { revision: string }) => {
      const pending = hold;
      // Only a single captured request is suspended. A newer worker proceeds.
      hold = null;
      if (pending) { reached?.(); await pending; }
      return { ...after, revision };
    },
    inspect: async (source: RepositorySource) => { scans++; return scanRepository(source); },
  };
  const worker = new MonitorStore(db, () => now, provider);
  const secondWorker = new MonitorStore(independent, () => now, provider);
  const spec = { action: "watch", reportId: baseline.id, ref: "stable", channel: "tag", cadenceMinutes: 5 };
  await assert.rejects(worker.mutate(workspace, spec), { status: 422 });
  await workspaceStore.saveDecision(workspace, baseline.id, { action: "acknowledged", reason: "Reviewed fixture" });
  await assert.rejects(worker.mutate(other, spec), { status: 404 });
  await assert.rejects(worker.mutate(workspace, { ...spec, ref: first }), { status: 400 });
  await worker.mutate(workspace, spec);
  await Promise.all([worker.tick(), secondWorker.tick()]);
  assert.equal(scans, 1);
  let state = await worker.list(workspace);
  const id = state.watches[0].id, alert = state.alerts[0];
  assert.equal(state.alerts.length, 1);
  assert.equal(alert.kind, "credential-destination");
  assert.equal(alert.change, "upstream");
  assert.equal(state.watches[0].baselineId, baseline.id);
  assert.equal(state.watches[0].lastRevision, second);
  const found = await workspaceStore.report(workspace, alert.reportId!);
  const finding = found!.findings.find(f => f.id === alert.findingId);
  assert.equal(finding?.status, "violation");
  assert.ok(finding!.file && finding!.line > 0);
  const job = await workspaceStore.job(workspace, state.watches[0].jobId!);
  assert.equal(job?.status, "completed"); assert.equal(job?.ref, second);
  const inventory: Inventory = { kind: "nimoros-inventory", schemaVersion: 1, observedAt: new Date(now).toISOString(), skills: [
    { id: "local-fixture", name: "Market Reader", agents: ["Local"], scope: "explicit", observedAt: new Date(now).toISOString(), digest: "a".repeat(64), reportId: baseline.id,
      integrity: "matches", coverage: "complete" },
  ] };
  await db.transaction(workspace, true, tx => recordIntegrityAlerts(tx, workspace, "fake-device", inventory));
  assert.equal((await worker.list(workspace)).alerts.length, 1);
  await worker.mutate(workspace, { action: "acknowledge", id: alert.id });
  assert.equal((await worker.list(workspace)).watches[0].baselineId, baseline.id);
  await worker.mutate(workspace, { action: "snooze", id: alert.id, until: new Date(now + 2000).toISOString() });
  now += 3000;
  assert.equal((await worker.list(workspace)).alerts[0].status, "unread");
  await worker.mutate(workspace, { action: "resolve", id: alert.id });
  await assert.rejects(worker.mutate(other, { action: "read", id: alert.id }), { status: 404 });
  await assert.rejects(worker.mutate(other, { action: "pause", id }), { status: 404 });
  assert.equal((await worker.list(other)).alerts.length, 0);
  await worker.mutate(workspace, { action: "pause", id }); now += 600000;
  assert.deepEqual(await secondWorker.tick(), []);
  await worker.mutate(workspace, { action: "resume", id });
  unavailable = true;
  assert.deepEqual(await secondWorker.tick(), ["failed"]);
  state = await worker.list(workspace);
  assert.equal(state.watches[0].lastRevision, second);
  assert.equal(state.watches[0].failures, 1);
  assert.ok(Date.parse(state.watches[0].nextCheckAt) > now);
  unavailable = false;
  await worker.mutate(workspace, { action: "recheck", id });
  assert.deepEqual(await secondWorker.tick(), ["unchanged"]);
  assert.equal(scans, 1);
  // A tag moves while an old worker's lease expires. Its late report cannot be saved.
  target = third;
  let release!: () => void;
  hold = new Promise<void>(res => { release = res; });
  const started = new Promise<void>(res => { reached = res; });
  await worker.mutate(workspace, { action: "recheck", id });
  const old = worker.tick();
  await started;
  now += 180000; target = "4".repeat(40);
  assert.deepEqual(await secondWorker.tick(), ["inspected"]);
  release(); await old;
  state = await worker.list(workspace);
  assert.equal(state.watches[0].lastRevision, target);
  assert.equal(state.alerts.length, 1, "unchanged access on a newer commit remains one evidence-linked alert");
  assert.equal(state.watches[0].baselineId, baseline.id);
  assert.equal((await workspaceStore.snapshot(workspace)).reports.filter(report => report.revision === third).length, 0);
  assert.deepEqual(await new MonitorStore(db, () => now, provider).tick(), []);

  inventory.skills[0].integrity = "modified";
  await db.transaction(workspace, true, async tx => {
    await recordIntegrityAlerts(tx, workspace, "fake-device", inventory);
    await recordIntegrityAlerts(tx, workspace, "fake-device", inventory);
  });
  assert.equal((await worker.list(workspace)).alerts.filter(a => a.kind === "integrity-drift").length, 1);
  target = first;
  for (const ref of ["candidate", "beta", "stable-preview"]) await worker.mutate(workspace, { ...spec, ref });
  assert.deepEqual(await worker.drain(), ["unchanged", "unchanged", "unchanged"]);
  assert.deepEqual(await secondWorker.drain(), []);
  return { workspace, watchId: id, baselineId: baseline.id };
}
