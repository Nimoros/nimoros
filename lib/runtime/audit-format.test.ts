import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRuntimeAudit } from "./audit-format";

test("runtime viewer opens only bounded redacted audit records", () => {
  const at = "2026-01-02T03:04:05.000Z";
  const digest = "sha256:" + "1".repeat(64);
  const run = { id: "run-" + "2".repeat(32), startedAt: at, finishedAt: at, status: "denied", digest,
    policyDigest: digest, backend: "wasm", events: [{ at, type: "denied", operation: "credential" }] };
  const data = { schema: "nimoros.runtime-audit/1", runs: [run] };
  assert.deepEqual(parseRuntimeAudit(JSON.stringify(data)), data);
  for (const modified of [{ ...run, token: "dummy-only" }, { ...run, events: [{ ...run.events[0], detail: "private" }] },
    { ...run, digest: "invalid" }, { ...run, startedAt: "2026-02-31T00:00:00.000Z" }, { ...run, status: "trusted" },
    { ...run, events: new Array(129).fill(run.events[0]) }]) {
    assert.throws(() => parseRuntimeAudit(JSON.stringify({ ...data, runs: [modified] })), /valid NIMOROS runtime audit/);
  }
  assert.throws(() => parseRuntimeAudit(JSON.stringify({ ...data, runs: [run, run] })));
  assert.throws(() => parseRuntimeAudit("a".repeat(2097153)));
});
