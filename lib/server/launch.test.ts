import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { createWorkspaceDatabase } from "./workspace-database";
import { launchContract } from "./launch-contract";

test("workspace deletion, retention, shared quotas and readiness remain scoped and durable",async t=>{
  const db=createWorkspaceDatabase(":memory:");
  t.after(()=>db.close());
  await launchContract(db);
});

test("release checks allow a blank domain without skipping build, storage or configured origin checks", t => {
  const cwd = mkdtempSync(join(tmpdir(), "nimoros-origin-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (env: Record<string, string> = {}) => spawnSync(process.execPath, [resolve("scripts/release-check.mjs")], {
    cwd, encoding: "utf8", env: { NODE_ENV: "production", DATABASE_URL: "postgres://localhost/test", ...env },
  });
  assert.match(run().stderr, /Blocked: Run npm run build/);
  const app = join(cwd, ".next/server/app");
  mkdirSync(app, { recursive: true });
  writeFileSync(join(app, "index.html"), "<html></html>");
  assert.equal(run().status, 0);
  const blank = run({ NIMOROS_SITE_URL: "", FLOWMEAD_SITE_URL: "http://localhost:3000" });
  assert.equal(blank.status, 0);
  assert.match(blank.stderr, /Warning: No public site URL/);
  assert.equal(run({ DATABASE_URL: "" }).status, 1);
  const site = "https://inspect.example.org";
  assert.equal(run({ NIMOROS_SITE_URL: site }).status, 1);
  const social = `<meta property="og:url" content="${site}"/><meta property="og:image" content="${site}/opengraph-image"/>`;
  writeFileSync(join(app, "index.html"), `<link rel="canonical" href="https://other.example.org"/>${social}`);
  assert.equal(run({ NIMOROS_SITE_URL: site }).status, 1);
  writeFileSync(join(app, "index.html"), `<link rel="canonical" href="${site}/"/>${social}`);
  assert.equal(run({ NIMOROS_SITE_URL: "inspect.example.org" }).status, 0);
  assert.equal(run({ NIMOROS_SITE_URL: site + "/" }).status, 0);
  assert.equal(run({ FLOWMEAD_SITE_URL: site }).status, 0);
  assert.equal(run().status, 1);
  assert.equal(run({ NIMOROS_SITE_URL: "https://other.example.org" }).status, 1);
});
