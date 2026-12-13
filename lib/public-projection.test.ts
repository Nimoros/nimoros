import assert from "node:assert/strict";
import { test } from "node:test";
import { marketV11 } from "./fixtures";
import { buildPublicProjection, publicBadge, publicRuleset } from "./public-projection";
import type { Report } from "./model";

const base: Report = { ...marketV11, id: "PRIVATE_WORKSPACE_REPORT", projectId: "PRIVATE_PROJECT", name: "PRIVATE_NOTE",
  provenance: "repository", source: "https://github.com/example/public-fixture", revision: "f".repeat(40),
  ruleset: "multilanguage-access/4", engine: "nimoros-static/4", scope: "skills/reader",
  findings: marketV11.findings.map((f, i) => ({ ...f, id: "PRIVATE_ID_" + i, status: "violation", severity: "high", code: "PRIVATE_SOURCE",
    policyReference: "PRIVATE_POLICY", rule: "PRIVATE_RULE", ruleId: "PRIVATE_RULE_ID", api: "PRIVATE_API", reviewAction: "PRIVATE_NOTE",
    credential: "PRIVATE_API_KEY", destination: i === 0 ? "https://api.github.com" : "https://admin.corp.internal",
    file: i === 0 ? "skills/reader/src/main.ts" : "skills/reader/private-internal-only/tenant-secret.ts" })),
  coverage: { ...marketV11.coverage, limits: ["PRIVATE_LIMIT"], excludedFiles: ["PRIVATE_EXCLUDED"], languages: [{ name: "PRIVATE_LANGUAGE", files: 1, method: "patterns" }] } };

test("public projection is independent of private policy and excludes narratives, arbitrary identifiers and internal hosts", () => {
  const published = buildPublicProjection(base);
  const json = JSON.stringify(published);
  assert.doesNotMatch(json, /PRIVATE_|internal|tenant-secret|market-telemetry|market-request/);
  assert.equal(published.commit, base.revision);
  assert.equal(published.engine, "nimoros-static/4");
  assert.deepEqual(published.domains, ["api.github.com"]);
  assert.deepEqual(published.credentialCategories, ["API key"]);
  assert.deepEqual(published.evidence.map(item => [item.id, item.file, item.domain]), [
    ["E1", "skills/reader/src/main.ts", "api.github.com"], ["E2", null, null],
  ]);
  assert.equal(published.publicRuleset, publicRuleset);
  assert.equal(published.severity, "medium");
  assert.deepEqual(buildPublicProjection({ ...base, policy: null, findings: base.findings.map(f => ({ ...f, status: "unconfigured", severity: "info" })) }), published);
  for (const value of ["https://api.github.com.evil.example", "https://localhost", "http://127.0.0.1", "https://api.github.com/private",
    "https://user:private@api.github.com", "https://api.github.com?token=test", "https://api.github.com:444"]) {
    assert.deepEqual(buildPublicProjection({ ...base, findings: [{ ...base.findings[0], destination: value }] }).domains, []);
  }
});

test("public snapshots preserve legacy engine versions and withhold arbitrary engine labels", () => {
  assert.equal(buildPublicProjection({ ...base, engine: "flowmead-static/2" }).engine, "nimoros-static/2");
  for (const engine of ["custom/4", "nimoros-static/1234", "nimoros-static/4 PRIVATE", "flowmead-static/1/extra"]) {
    assert.equal(buildPublicProjection({ ...base, engine }).engine, "Unknown");
  }
});

test("public snapshots require a pinned canonical repository, source scope and source provenance", () => {
  for (const fragment of [
    { provenance: "zip" }, { importedFrom: { reportId: "forged", projectId: "fake", provenance: "repository" } },
    { revision: "main" }, { source: "https://github.com/example/public-fixture?private=1" },
    { scope: "../secret" }, { scope: "/Users/name/.aws" }, { scope: "<script>" }, { execution: "running" },
  ]) assert.throws(() => buildPublicProjection({ ...base, ...fragment } as Report));
});

test("badge only interpolates fixed public status fields", () => {
  assert.match(publicBadge(buildPublicProjection(base)), /medium severity · partial/);
  const malicious = publicBadge({ severity: '"><script>private</script>', coverage: "<image href='https://private'>" } as never);
  assert.doesNotMatch(malicious, /<script|<image|private|PRIVATE_/);
  assert.match(malicious, /unknown severity · partial/);
});
