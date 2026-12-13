// Fixture preparation for test-browser.mjs only. Every store receives the
// caller's temporary SQLite filename. No registry or repository is contacted.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { createJiti } from "jiti";

const modules = createJiti(import.meta.url);
export async function browserZips() {
  const { zipFixture } = await modules.import("../lib/server/zip-fixture.ts");
  return {
    source: zipFixture([{ path: "index.ts", text: 'export const greeting = "Hello";' }]),
    metadata: zipFixture([{ path: "package.json", text: '{"name":"metadata-only"}' }]),
    partial: zipFixture([{ path: "index.ts", text: "export const value = 1;" }, { path: ".env", text: "EXCLUDED=true" }]),
  };
}

export async function seedBrowserWorkspace(database) {
  const { WorkspaceStore } = await modules.import("../lib/server/workspace-store.ts");
  const { readLocalSource } = await modules.import("../lib/analysis/local.ts");
  const { captureSkill } = await modules.import("../lib/installed/manifest.ts");
  const { scanRepository } = await modules.import("../lib/server/scan.ts");
  const { createWorkspaceDatabase } = await modules.import("../lib/server/workspace-database.ts");
  const db = createWorkspaceDatabase(database);
  const store = new WorkspaceStore(db);
  try {
    const workspace = await store.workspace();
    const project = { id: "github-111", name: "Market Reader fixture", repository: "https://github.com/example/market-reader-fixture",
      description: "Browser test fixture", ref: "main" };
    function snapshot(directory, revision) {
      const manifestDigest = captureSkill(realpathSync(directory)).digest;
      assert.ok(manifestDigest, "The synthetic fixture must have a complete manifest.");
      return { ...readLocalSource(directory), project, ref: "main", requestedRef: "main", revision, manifestDigest };
    }
    const beforeSource = snapshot("samples/market-reader/v1", "a".repeat(40));
    const before = await store.saveInspection(workspace, beforeSource, scanRepository(beforeSource));
    await store.saveDecision(workspace, before.id, { action: "acknowledged", reason: "Reviewed test fixture." });
    await store.setBaseline(workspace, project.id, before.id, null);
    const afterSource = snapshot("samples/market-reader/v1.1", "b".repeat(40));
    const after = await store.saveInspection(workspace, afterSource, scanRepository(afterSource));
    return { workspace, before, after, afterSource };
  } finally { await store.close(); }
}

export async function checkFixtureWatchAndPairInventory(database, seed) {
  const { createWorkspaceDatabase } = await modules.import("../lib/server/workspace-database.ts");
  const { MonitorStore } = await modules.import("../lib/server/monitor-store.ts");
  const { InstalledStore } = await modules.import("../lib/server/installed-store.ts");
  const { WorkspaceStore } = await modules.import("../lib/server/workspace-store.ts");
  const { scanRepository } = await modules.import("../lib/server/scan.ts");
  const db = createWorkspaceDatabase(database);
  try {
    const { project, revision, ref } = seed.afterSource;
    const monitor = new MonitorStore(db, Date.now, {
      resolve: async () => ({ project, revision, ref, repository: project.repository }),
      download: async () => seed.afterSource,
      inspect: async source => scanRepository(source),
    });
    assert.deepEqual(await monitor.tick(), ["inspected"]);
    const { watches } = await monitor.list(seed.workspace);
    assert.equal(watches[0].baselineId, seed.before.id);
    assert.equal(watches[0].lastReportId, seed.after.id);
    assert.ok(watches[0].lastSuccessAt);
    const workspace = new WorkspaceStore(db);
    await workspace.saveDecision(seed.workspace, seed.after.id, {action:"acknowledged", reason:"Reviewed the updated browser fixture."});
    const installed = new InstalledStore(db);
    const { code } = await installed.createPairing(seed.workspace);
    const { token, deviceId } = await installed.pair(code);
    const observedAt = new Date().toISOString();
    const rows = [];
    for (const [id, report] of [["baseline", seed.before], ["latest", seed.after]]) {
      const proof = await workspace.reviewedManifest(seed.workspace, report.id, report.manifestDigest);
      rows.push({id, name:"Fixture " + id, digest:proof.digest, reportId:proof.reportId, agents:["Local"], scope:"project",
        integrity:"matches", coverage:"complete", source:proof.source, directory:proof.directory || ".", observedAt});
    }
    const inventory = {kind:"nimoros-inventory", schemaVersion:1, observedAt};
    const unlinked = {...rows[1], id:"unlinked", name:"Fixture without report"};
    delete unlinked.reportId;
    const mismatch = {...rows[0], id:"mismatch", name:"Fixture with inconsistent digest", digest:rows[1].digest};
    await installed.sync(token, {...inventory, skills:[...rows, unlinked, mismatch]});
    await installed.saveImport(seed.workspace, {...inventory, skills:[{...rows[1],id:"manual", name:"Manually imported fixture"}]});
    const otherPair = await installed.pair((await installed.createPairing(seed.workspace)).code);
    await installed.sync(otherPair.token, {...inventory, skills:rows});
    await installed.revoke(seed.workspace, otherPair.deviceId);
    return { deviceId, revokedId:otherPair.deviceId };
  } finally { await db.close(); }
}

export async function accountSession(database) {
  const { AccountStore } = await modules.import("../lib/server/auth.ts");
  const { WorkspaceStore } = await modules.import("../lib/server/workspace-store.ts");
  const { createWorkspaceDatabase } = await modules.import("../lib/server/workspace-database.ts");
  const db = createWorkspaceDatabase(database);
  try {
    const guest = await new WorkspaceStore(db).workspace();
    return (await new AccountStore(db).signIn(guest,"fixture-account")).token;
  } finally { await db.close(); }
}
