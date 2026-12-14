import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { jobsContract } from "./jobs-contract";
import { createWorkspaceDatabase } from "./workspace-database";

test("manual inspection workers drain without polling, recover leases and preserve cancellation across connections", { timeout: 20_000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "nimoros-queue-"));
  const file = join(dir, "queue.sqlite");
  const db = createWorkspaceDatabase(file), second = createWorkspaceDatabase(file);
  t.after(async () => { await db.close(); await second.close(); rmSync(dir, { recursive: true, force: true }); });
  await jobsContract(db, second);
});

test("scheduler loads GitHub App configuration from .env and respects explicit overrides", t => {
  const cwd = mkdtempSync(join(tmpdir(), "nimoros-scheduler-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, ".env"), "NIMOROS_GITHUB_APP_ID=123\n");
  // Record the first scheduling cycle without starting workers or inheriting credentials.
  const probe = `
    import childProcess from "node:child_process";
    import { EventEmitter } from "node:events";
    import { syncBuiltinESMExports } from "node:module";
    childProcess.spawn = (_, args) => {
      console.log(args.join(" "));
      const child = new EventEmitter();
      queueMicrotask(() => { child.emit("exit", 0); process.emit("SIGTERM"); });
      return child;
    };
    syncBuiltinESMExports();
    await import(process.argv[1]);
  `;
  const scheduler = pathToFileURL(resolve("scripts/schedule.mjs")).href;
  const run = (env: Record<string, string> = {}) => {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", probe, scheduler], {
      cwd, env: { NODE_ENV: "production", ...env }, encoding: "utf8", timeout: 5000,
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split(/\r?\n/);
  };
  assert.deepEqual(run(), ["scripts/run-monitor.mjs", "scripts/github-app.mjs once"]);
  assert.deepEqual(run({ NIMOROS_GITHUB_APP_ID: "" }), ["scripts/run-monitor.mjs"]);
});
