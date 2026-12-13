import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateCi } from "../ci";
import { coverageCounts, coverageLabel, policyResult, staticRisk } from "../evaluation";
import { exportMarkdown } from "../export";
import { dynamicConnector, marketV1, marketV11 } from "../fixtures";
import type { Report } from "../model";
import { scanRepository } from "../server/scan";
import { initialPolicy } from "../workspace";
import { inspectionReport } from "./report";

test("metadata alone cannot produce a clean verdict in a report, Markdown or CI", () => {
  const scan = scanRepository({ files: [], unsupportedFiles: [], limits: [], packageMetadata: '{"name":"metadata-only"}' });
  const report = inspectionReport({ id: "metadata", projectId: "metadata", source: "metadata.zip",
    name: "metadata", provenance: "zip", version: "v1" }, scan, initialPolicy);
  assert.equal(report.coverage.analyzedFiles.length, 0);
  assert.equal(policyResult(report), "No source evaluated");
  assert.equal(coverageLabel(report), "No source evaluated");
  assert.match(exportMarkdown(report), /No source evaluated/);
  assert.equal(staticRisk(report), null);
  const ci = evaluateCi(report);
  assert.equal(ci.outcome, "incomplete");
  assert.equal(ci.conclusion, "failure");
  assert.match(ci.summary, /No source evaluated/);
});

test("partial reports preserve findings and surface missing checks", () => {
  const gaps = { ...marketV1.coverage, unsupportedFiles: ["binary.wasm"], excludedFiles: [".env"], parseFailures: ["broken.ts"] };
  const partial: Report = { ...marketV1, coverage: gaps };
  assert.equal(policyResult(partial), "Incomplete coverage");
  assert.equal(coverageLabel(partial), "Partial coverage");
  assert.match(coverageCounts(partial), /1 unsupported · 1 excluded · 1 failed to parse/);
  assert.match(exportMarkdown(partial), /Incomplete coverage/);
  assert.equal(policyResult({ ...marketV11, coverage: gaps }), "Violations found");
  assert.equal(evaluateCi({ ...marketV11, coverage: gaps }).outcome, "denied");
  assert.equal(policyResult(dynamicConnector), "Review required");
  assert.equal(staticRisk(partial), null);
  assert.equal(staticRisk(dynamicConnector), null);
  assert.equal(staticRisk({ ...marketV1, policy: null }), null);
  assert.equal(staticRisk({ ...marketV1, execution: "failed" }), null);
  assert.equal(staticRisk({ ...marketV1, findings: [{ ...marketV1.findings[0], status: "unconfigured" }] }), null);
});

test("static risk scores use only configured, complete evidence and are bounded", () => {
  assert.deepEqual(staticRisk(marketV1), { violations: 0, reviews: 0, score: 0 });
  const findings = [...marketV11.findings, dynamicConnector.findings[0]];
  assert.deepEqual(staticRisk({ ...marketV11, findings }), { violations: 1, reviews: 1, score: 35 });
  assert.equal(staticRisk({ ...marketV11, findings: Array(5).fill(marketV11.findings[1]) })?.score, 100);
});
