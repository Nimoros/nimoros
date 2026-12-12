// Run only against the disposable SQLite server started by the release checks.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);

export async function verifyInstalledHttp(origin) {
  const url = new URL(origin);
  assert.equal(url.protocol, "http:");
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
  const state = await mkdtemp(join(tmpdir(), "nimoros-device-http-"));
  const cli = (...args) => exec(process.execPath, ["bin/flowmead.mjs", ...args], {
    env: { ...process.env, NIMOROS_STATE_DIR: state }, timeout: 20_000,
  });
  const when = new Date().toISOString();
  const inventory = { schemaVersion: 1, kind: "nimoros-inventory", observedAt: when, skills: [{
    id: "local-http-fixture", name: "Local reader", scope: "explicit", agents: ["Local"],
    observedAt: when, digest: "a".repeat(64), coverage: "partial", integrity: "modified",
    findings: [{ operation: "filesystem_read", file: "src/reader.ts", line: 3 }],
  }] };
  const call = (path, cookie, body, extra = {}) => fetch(url.origin + path, {
    method: body ? "POST" : "GET", redirect: "error",
    headers: { ...(body && { "Content-Type": "application/json" }), ...(cookie && { Cookie: cookie }), ...extra },
    ...(body && { body: JSON.stringify(body) }),
  });
  async function cookie() {
    const response = await call("/api/workspace");
    assert.equal(response.status, 200);
    const value = response.headers.get("set-cookie")?.split(";")[0];
    assert.match(value || "", /^flowmead_workspace=[a-f0-9]{64}$/);
    await response.arrayBuffer();
    return value;
  }
  try {
    const [a, b] = await Promise.all([cookie(), cookie()]);
    assert.notEqual(a, b);
    const sample = (await (await call("/api/workspace?sample=market-reader")).json()).reports[0];
    const saved = await call("/api/workspace", a, { action: "import", json: JSON.stringify(sample) });
    assert.equal(saved.status, 200);
    const reportId = (await saved.json()).result.id;
    assert.equal((await call("/api/workspace?report=" + reportId, b)).status, 404);
    assert.equal((await call("/api/workspace", b, { action: "export", reportId, format: "json" })).status, 404);
    assert.equal((await call("/api/workspace", b, { action: "decision", reportId, decision: { action: "acknowledged", reason: "Synthetic check" } })).status, 404);
    assert.equal((await call("/api/monitoring", b, { action: "watch", reportId, ref: "main" })).status, 404);
    assert.equal((await call("/api/installed")).status, 401);
    assert.equal((await call("/api/installed", a, { action: "pair" }, { Origin: "https://untrusted.invalid" })).status, 403);
    const file = join(state, "inventory.json");
    await writeFile(file, JSON.stringify({ ...inventory, rawEnvironment: "fixture-secret-value", absoluteRoot: "/Users/fixture-user" }));
    const preview = await cli("sync", "--file", file);
    assert.deepEqual(JSON.parse(preview.stdout), inventory);
    assert.doesNotMatch(preview.stdout, /fixture-secret-value|fixture-user/);
    assert.deepEqual((await (await call("/api/installed", a)).json()).observations, []);
    assert.equal((await call("/api/installed", a, { action: "import", inventory })).status, 200);
    const manual = await (await call("/api/installed", a)).json();
    assert.equal(manual.observations[0].inventory.skills[0].integrity, "unverified");
    const pairing = await (await call("/api/installed", a, { action: "pair" })).json();
    await cli("pair", "--url", url.origin, "--code", pairing.code);
    const paired = JSON.parse(await readFile(join(state, "device.json"), "utf8"));
    assert.equal((await call("/api/installed/device", null, { action: "pair", code: pairing.code })).status, 401);
    await cli("sync", "--file", file, "--confirm");
    const first = await (await call("/api/installed", a)).json();
    assert.equal(first.observations.find(x => x.deviceId === paired.deviceId).inventory.skills[0].findings[0].line, 3);
    const second = await (await call("/api/installed", b)).json();
    assert.equal(second.devices.length, 0);
    assert.equal(second.observations.length, 0);
    assert.equal((await call("/api/installed", b, { action: "revoke", deviceId: paired.deviceId })).status, 404);
    assert.equal((await call("/api/installed", a, { action: "revoke", deviceId: paired.deviceId })).status, 200);
    assert.equal((await call("/api/installed/device", null, { action: "sync", inventory }, { Authorization: "Bearer " + paired.token })).status, 401);
    await cli("disconnect");
    console.log("Installed inventory HTTP + CLI passed: preview/import, pairing, private sync, CSRF, ownership and revocation.");
  } finally { await rm(state, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.NIMOROS_DISPOSABLE_ORIGIN) throw new Error("Set NIMOROS_DISPOSABLE_ORIGIN to a disposable local test server.");
  await verifyInstalledHttp(process.env.NIMOROS_DISPOSABLE_ORIGIN);
}
