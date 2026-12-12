import assert from "node:assert/strict";
import { test } from "node:test";
import { marketV11 } from "./fixtures";
import type { Report } from "./model";
import { nextInspection, recentSkillRows } from "./recent-skills";

const repository: Report = {
  ...marketV11, id: "report", provenance: "repository", source: "https://github.com/org/repo",
  requestedRef: "feature/foo", revision: "b".repeat(40), scope: "skills/reader",
};
const low: Report = {
  ...repository, findings: [{ ...repository.findings[0], severity: "low" }],
};

test("recent skills reflect the strongest recorded evidence and preserve uncertainty", () => {
  const risk = (report: Report) => recentSkillRows([report], "", "", "risk")[0].risk;
  const partial = { ...low.coverage, unsupportedFiles: ["plugin.bin"] };
  assert.equal(risk(repository), "high");
  assert.equal(risk({ ...repository, coverage: partial }), "high");
  assert.equal(risk(low), "low");
  assert.equal(risk({ ...low, coverage: partial }), "unknown");
  assert.equal(risk({ ...low, policy: null }), "unknown");
  assert.equal(risk({ ...low, findings: [], execution: "failed" }), "unknown");
  assert.equal(risk({ ...low, findings: [] }), "none");
});

test("skill filters and ordering exclude direct and imported samples", () => {
  const imported: Report = { ...marketV11, provenance: "imported",
    importedFrom: { reportId: marketV11.id, projectId: marketV11.projectId, provenance: "sample" } };
  const reports = [marketV11, imported, repository, {
    ...low, id: "new", scope: "skills/other", createdAt: "2026-12-12T01:00:00Z",
  }];
  const ids = (query: string, risk: string, sort: string) =>
    recentSkillRows(reports, query, risk, sort).map(row => row.report.id);
  assert.deepEqual(ids("", "", "newest"), ["new", "report"]);
  assert.deepEqual(ids("", "", "risk"), ["report", "new"]);
  assert.deepEqual(ids(" SKILLS/reader ", "high", "newest"), ["report"]);
  assert.deepEqual(ids("reader", "medium", "newest"), []);
});

test("rescan opens the matching inspection form with its original scope and selected ref", () => {
  const form = (report: Report) => new URL(nextInspection(report).href, "https://example.test");
  assert.equal(form(repository).pathname, "/app/inspect");
  assert.deepEqual(Object.fromEntries(form(repository).searchParams), {
    repository: repository.source, ref: "feature/foo", scope: "skills/reader",
  });
  assert.equal(form({ ...repository, requestedRef: "" }).searchParams.get("ref"), "");
  assert.equal(nextInspection({ ...repository, provenance: "zip" }).href, "/analyze");
  assert.equal(nextInspection({ ...repository, provenance: "local" }).href, "/app/inspect?mode=cli");
  assert.equal(nextInspection({ ...repository, provenance: "imported" }).href, "/app/inspect?mode=local");
});
