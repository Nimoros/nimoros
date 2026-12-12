import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createWorkspaceDatabase } from "./workspace-database";
import { monitorContract } from "./monitor-contract";
import { MonitorStore } from "./monitor-store";
import { resolveWatchedRevision } from "./github";

test("leased monitoring preserves the installed baseline, stores exact evidence, and discards out-of-order results after a moved tag", async t => {
  const dir = mkdtempSync(join(tmpdir(), "monitor-contract-"));
  const path = join(dir, "test.sqlite");
  const a = createWorkspaceDatabase(path), b = createWorkspaceDatabase(path);
  t.after(async () => { await a.close(); await b.close(); rmSync(dir, { recursive: true, force: true }); });
  const result = await monitorContract(a, b);
  const reopened = createWorkspaceDatabase(path);
  try { assert.equal((await new MonitorStore(reopened).list(result.workspace)).watches[0].baselineId, result.baselineId); }
  finally { await reopened.close(); }
});

test("GitHub watcher differentiates branch, tag and latest stable release and peels annotated tags to their commit", async t => {
  const base = "https://api.github.com/repos/example/reader";
  const requested: string[] = [];
  const sha = "d".repeat(40), annotated = "a".repeat(40);
  t.mock.method(globalThis, "fetch", async (input: URL | string) => {
    const path = String(input);
    requested.push(path);
    const body = path === base ? { private: false, visibility: "public", full_name: "example/reader", id: 1, default_branch: "main" }
      : path.endsWith("/latest") ? { tag_name: "v1.2", draft: false, prerelease: false }
      : path.includes("/git/ref/tags") ? { object: { type: "tag", sha: annotated } }
      : { object: { type: "commit", sha } };
    return Response.json(body);
  });
  for (const channel of ["branch", "tag", "release"] as const) {
    const revision = await resolveWatchedRevision("https://github.com/example/reader", "topic", channel, new AbortController().signal);
    assert.equal(revision.revision, sha);
  }
  assert.ok(requested.includes(base + "/git/ref/heads/topic") && requested.includes(base + "/git/ref/tags/topic"));
  assert.ok(requested.includes(base + "/git/ref/tags/v1.2") && requested.includes(base + "/git/tags/" + annotated));
});
