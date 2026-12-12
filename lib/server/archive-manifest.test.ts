import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { create } from "tar";
import { manifestDigest } from "../installed/digest";
import { policyDigest } from "../installed/policy-proof";
import { readRepositoryArchive } from "./github";
import { WorkspaceStore } from "./workspace-store";
import { scanRepository } from "./scan";

test("reviewed repository attestations bind the complete file manifest and workspace", async t => {
  const temp = mkdtempSync(join(tmpdir(), "nimoros-proof-"));
  const store = new WorkspaceStore(":memory:");
  t.after(async () => { await store.close(); rmSync(temp, { recursive: true, force: true }); });
  const skill = join(temp, "snapshot", "skill");
  mkdirSync(skill, { recursive: true });
  const entries = [{ path: "SKILL.md", bytes: Buffer.from("# Local example\n") }, { path: "image.bin", bytes: Buffer.from([0, 255]) }];
  for (const file of entries) writeFileSync(join(skill, file.path), file.bytes);
  function archive() {
    const file = join(temp, "archive.tar.gz");
    create({ cwd: temp, gzip: true, sync: true, file }, ["snapshot"]);
    return readRepositoryArchive(readFileSync(file), "skill");
  }
  const contents = await archive();
  const digest = manifestDigest(entries.map(entry => ({ path: entry.path, digest: createHash("sha256").update(entry.bytes).digest("hex") })));
  assert.equal(contents.manifestDigest, digest);
  const workspace = await store.workspace(), other = await store.workspace();
  const report = await store.saveInspection(workspace, { ...contents, project: { id: "github-42", name: "Example", description: "",
    repository: "https://github.com/example/fixture", ref: "main" }, ref: "main", revision: "a".repeat(40) }, scanRepository(contents));
  await assert.rejects(store.reviewedManifest(workspace, report.id, digest), { status: 404 });
  const accept = { action: "acknowledged", reason: "Reviewed source files." };
  await store.saveDecision(workspace, report.id, accept);
  const proof=await store.reviewedManifest(workspace, report.id, digest);
  assert.equal(proof.revision, report.revision);
  assert.equal(proof.policyDigest, policyDigest(report.policy!));
  assert.equal(Object.hasOwn(proof,"policy"), false);
  await assert.rejects(store.reviewedManifest(other, report.id, digest), { status: 404 });
  await assert.rejects(store.reviewedManifest(workspace, report.id, "f".repeat(64)), { status: 404 });
  const imported = await store.importReport(other, JSON.stringify({ ...report, decision: accept, approved: true }));
  await assert.rejects(store.reviewedManifest(other, imported.id, digest), { status: 404 });
  assert.equal((await store.snapshot(other)).baselines.length, 0);
  await store.saveDecision(workspace, report.id, { action: "deferred", reason: "Need another review." });
  await assert.rejects(store.reviewedManifest(workspace, report.id, digest), { status: 404 });
  symlinkSync("SKILL.md", join(skill, "link"));
  assert.equal((await archive()).manifestDigest, undefined);
});
