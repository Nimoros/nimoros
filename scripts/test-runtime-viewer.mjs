import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, readFile } from "node:fs/promises";
import { join } from "node:path";

// The CLI enters only the bundled numeric fixture, with an empty capability list.
export async function verifyRuntimeViewer({ directory, env, go, visible, upload, viewport, evaluate, offline, enter, fits, click }) {
  const base = join(directory, "runtime-demo");
  await cp("samples/runtime-counter", base, { recursive: true });
  const path = join(base, "skill");
  const policy = join(base, "policy.json");
  const command = (args, enabled = false) => {
    const result = spawnSync(process.execPath, ["bin/flowmead.mjs", ...args],
      { env: { PATH: process.env.PATH, NIMOROS_STATE_DIR: env.NIMOROS_STATE_DIR, NIMOROS_RUNTIME_ENABLED: enabled ? "1" : "0" },
        encoding: "utf8", timeout: 30000 });
    assert.equal(result.status, 0, result.stderr);
    return result;
  };
  const preview = command(["approve","--path",path]);
  const digest = /--digest ([a-f0-9]{64})/.exec(preview.stderr)?.[1];
  assert.ok(digest);
  command(["approve","--path",path,"--digest",digest,"--confirm"]);
  command(["runtime","run","--path",path,"--policy",policy,"--confirm"], true);
  const file = join(directory, "runtime-audit.json");
  command(["runtime","audit","--json","--out",file]);
  const { runs } = JSON.parse(await readFile(file, "utf8"));
  assert.equal(runs.length, 1);
  assert.equal(runs[0].status, "completed");
  await go("/app/runtime");
  await visible("Open a local audit");
  await viewport(390);
  await upload(join(directory, "invalid.json"));
  await visible("Choose a valid NIMOROS runtime audit export");
  await offline(true);
  try {
    await upload(file);
    await visible("1 run in this export");
    await evaluate("document.querySelector('section[aria-label=\"Runtime observations\"] summary').focus()");
    await enter();
    await visible("sha256:" + digest);
    await visible(runs[0].id);
    await fits();
    await viewport(1280);
    await fits();
    await click("Clear audit");
    assert.equal(await evaluate("!!document.querySelector('section[aria-label=\"Runtime observations\"]')"), false);
  } finally { await offline(false); }
  console.log("Runtime audit passed: approved synthetic module, real isolated run, CLI export, offline file preview, keyboard and clearing.");
}
