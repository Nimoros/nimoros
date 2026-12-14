import assert from "node:assert/strict";
import type { RepositorySource } from "./github";
import { WorkspaceError } from "./http";
import { InspectionQueue } from "./jobs";
import { scanRepository } from "./scan";
import { recordHeartbeat } from "./worker-heartbeat";
import type { WorkspaceDatabase } from "./workspace-database";
import { WorkspaceStore } from "./workspace-store";

export async function jobsContract(db: WorkspaceDatabase, second: WorkspaceDatabase = db) {
  const store = new WorkspaceStore(db);
  const workspace = await store.workspace();
  const input = { repository: "https://github.com/example/queue", ref: "main", scope: "" };
  const source: RepositorySource = {
    ...input, revision: "1".repeat(40),
    project: { repository: input.repository, ref: input.ref, id: "github-145", name: "example/queue", description: "Inspection queue test" },
    files: [{ path: "main.ts", text: "export const version = 1;" }], unsupportedFiles: [], limits: [],
  };
  let now = Date.now();
  const clock = () => now;
  const provider = { load: async () => source, inspect: async () => scanRepository(source) };
  const queue = new InspectionQueue(db, clock, provider);
  const restarted = new InspectionQueue(second, clock, provider);
  const enqueue = (key: string) => store.enqueue(workspace, key, input);
  for (const key of ["first", "second", "third", "fourth"]) await enqueue(key);
  // A scheduled invocation with one slot left must leave the other jobs for the next worker.
  assert.deepEqual(await queue.drainBatch(0), []);
  assert.deepEqual(await queue.drainBatch(1), ["completed"]);
  assert.deepEqual(await restarted.drainBatch(), ["completed", "completed", "completed"]);
  assert.deepEqual(await queue.drainBatch(), []);
  assert.equal((await store.snapshot(workspace)).reports.length, 1);

  // Hold all three leases on two connections. A fourth claim must wait even
  // across processes. A stopped worker must not overwrite a newer revision.
  let started = 0;
  const held = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<void>();
  const blocking = {
    ...provider, load: async () => {
      if (++started === 3) ready.resolve();
      await held.promise;
      return { ...source, revision: "2".repeat(40) };
    },
  };
  const heldJobs = [];
  for (const key of ["held-1", "held-2", "held-3", "waiting"]) heldJobs.push(await enqueue(key));
  const old = Promise.all(heldJobs.slice(0, 3).map((job, i) =>
    new InspectionQueue(i === 1 ? second : db, clock, blocking).runOne({ workspace, id: job.id })));
  await Promise.race([ready.promise, old.then(() => { throw new Error("Leased jobs returned early."); })]);
  assert.equal(await restarted.runOne(), undefined);
  assert.equal((await store.stopJob(workspace, heldJobs[0].id, "cancelled")).status, "cancelled");
  assert.equal(await restarted.runOne(), "completed");
  now += 90_000;
  assert.deepEqual(await restarted.drainBatch(), ["completed", "completed"]);
  held.resolve();
  assert.deepEqual(await old, ["superseded", "superseded", "superseded"]);
  assert.equal((await store.job(workspace, heldJobs[0].id))?.status, "cancelled");
  assert.equal((await store.snapshot(workspace)).reports.length, 1);

  const unavailable = new InspectionQueue(db, clock, {
    ...provider, load: async () => { throw new WorkspaceError("Temporary connection failure.", 502); },
  });
  const transient = await enqueue("transient");
  assert.equal(await unavailable.runOne(), "retry");
  assert.equal(await restarted.runOne(), undefined);
  now += 2_000;
  assert.equal(await unavailable.runOne(), "retry");
  now += 4_000;
  assert.equal(await unavailable.runOne(), "failed");
  assert.equal((await store.job(workspace, transient.id))?.status, "failed");
  const limited = await enqueue("limited");
  assert.equal(await new InspectionQueue(db, clock, {
    ...provider, load: async () => { throw new WorkspaceError("Retry after reset.", 429); },
  }).runOne(), "failed");
  assert.equal((await store.job(workspace, limited.id))?.error, "Retry after reset.");

  // A pre-lease manual job is recoverable, but watches have their own owner.
  const manual = await enqueue("legacy");
  const watch = await store.enqueue(workspace, "watch", input, "monitor");
  for (const job of [manual, watch]) await store.transitionJob(workspace, job.id, "queued", "fetching");
  now += 90_000;
  assert.deepEqual(await restarted.drainBatch(), ["completed"]);
  assert.equal((await store.job(workspace, manual.id))?.status, "completed");
  assert.equal((await store.job(workspace, watch.id))?.status, "fetching");
  await store.stopJob(workspace, watch.id, "cancelled");
  assert.equal((await db.query("SELECT job FROM nimoros.inspection_runs WHERE workspace=?", [workspace])).length, 0);
  await recordHeartbeat("inspections", db);
  await recordHeartbeat("inspections", second);
  assert.equal((await db.query("SELECT worker FROM nimoros.worker_heartbeats WHERE worker='inspections'")).length, 1);
}
