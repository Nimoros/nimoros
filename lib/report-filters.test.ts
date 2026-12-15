import assert from "node:assert/strict";
import { test } from "node:test";
import { marketV11 } from "./fixtures";
import type { Decision, Report } from "./model";
import { matchingReports } from "./report-filters";
import { emptyWorkspace } from "./workspace";

const report: Report = { ...marketV11, id: "saved", provenance: "repository" };
const acknowledged: Decision = { action: "acknowledged", reason: "Reviewed the evidence." };

test("Recorded since includes local midnight and excludes the preceding millisecond", () => {
  const midnight = new Date(2026, 11, 15).getTime();
  const reports = [-1, 0, 1].map(offset => ({
    ...report, id: String(offset), createdAt: new Date(midnight + offset).toISOString(),
  }));
  const state = { workspace: { ...emptyWorkspace, reports }, temporary: [], localDecisions: {}, localFindingDecisions: {} };
  assert.deepEqual(matchingReports(state, { date: "2026-12-15" }).map(row => row.id), ["1", "0"]);
  assert.equal(matchingReports(state, { date: "" }).length, 3);
});

test("preview review filters use local report and finding decisions without affecting saved reports", () => {
  const flagged = { ...report.findings[0], id: "flagged", status: "violation" as const };
  const matched = { ...flagged, id: "allowed", status: "match" as const };
  const preview = { ...report, provenance: "imported" as const, findings: [flagged, matched] };
  const state = {
    workspace: { ...emptyWorkspace, reports: [report], decisions: { saved: acknowledged } },
    temporary: ["report", "finding", "partial", "expired"].map(key => ({
      ...preview, id: "preview-" + key,
      findings: key === "partial" ? [flagged, { ...flagged, id: "other" }] : preview.findings,
    })),
    localDecisions: { "preview-report": acknowledged },
    localFindingDecisions: {
      "preview-finding": { flagged: acknowledged },
      "preview-partial": { flagged: acknowledged },
      "preview-expired": { flagged: { ...acknowledged, action: "suppressed" as const, expiresAt: "2000-01-01T00:00:00Z" } },
    },
  };
  const ids = (review: string, source = "preview") => matchingReports(state, { source, review }).map(row => row.id);
  assert.deepEqual(ids("reviewed"), ["preview-report", "preview-finding"]);
  assert.deepEqual(ids("open"), ["preview-partial", "preview-expired"]);
  assert.deepEqual(ids("reviewed", "repository"), ["saved"]);
});
