import assert from "node:assert/strict";
import { dashboardSummary } from "../dashboard";
import { compareReports } from "../evaluation";
import { exportJson, exportMarkdown } from "../export";
import { activityPoints } from "../inspection-activity";
import type { WorkspaceSnapshot } from "../model";
import { workspaceAccessPaths } from "../workspace-graph";
import { assembleWorkspace, ChangedIndex, isSummary, reportPageSize } from "../workspace-index";
import { scanRepository } from "./scan";
import type { WorkspaceDatabase } from "./workspace-database";
import { WorkspaceStore } from "./workspace-store";

export async function workspaceIndexContract(db: WorkspaceDatabase) {
  const store = new WorkspaceStore(db);
  const workspace = await store.workspace(), other = await store.workspace();
  const input = {
    project: { repository: "https://github.com/example/pages", ref: "main", id: "github-777", name: "example/pages", description: "Pages" },
    ref: "main", revision: "c".repeat(40), files: [{ path: "index.ts", text: 'fetch("https://api.example.org");' }],
    unsupportedFiles: [], limits: [],
  };
  const latest = await store.saveInspection(workspace, input, scanRepository(input));
  const old = Array.from({ length: 2 * reportPageSize }, (_, i) => ({
    ...latest, id: "inspection-" + (i + 10).toString(16).padStart(32, "0"),
    createdAt: "2024-01-01T00:00:00.000Z", version: "Older " + i,
    findings: latest.findings.map(f => ({ ...f, code: "DETAIL_ONLY_" + "x".repeat(4000), destination: "https://old.example.org" })),
    dependencies: { "package-name": "1.0.1" },
  }));
  await db.transaction(workspace, true, async tx => {
    for (const report of old) {
      await tx.query("INSERT INTO public.reports(workspace,id,project,created_at,data) VALUES(?,?,?,?,?)",
        [workspace, report.id, report.projectId, report.createdAt, JSON.stringify(report)]);
    }
  });
  const baseline = old.at(-1)!;
  await store.setBaseline(workspace, latest.projectId, baseline.id, null);
  const full = await store.snapshot(workspace);
  const index = await store.index(workspace);
  assert.ok("workspace" in index);
  assert.equal(index.reportKeys.length, 41);
  assert.equal(index.workspace.reports.length, 0);
  assert.ok(!JSON.stringify(index).includes(workspace));
  assert.equal(JSON.stringify(index).includes("DETAIL_ONLY_"), false);
  const stamp = index.scope + "." + index.workspace.revision;
  assert.deepEqual(await store.index(workspace, stamp), { unchanged: true });
  assert.ok("workspace" in await store.index(other, stamp));
  await assert.rejects(store.reportPage(other, index.scope, "", 20), { status: 409 });
  await assert.rejects(store.reportPage(workspace, index.scope, "", 21), { status: 400 });
  await assert.rejects(store.reportPage(workspace, index.scope, "removed", 10), { status: 409 });
  const sizes: number[] = [];
  const load = async (after: string, limit: number) => {
    const response = await store.reportPage(workspace, index.scope, after, limit);
    assert.equal(JSON.stringify(response).includes("DETAIL_ONLY_"), false);
    sizes.push(response.reports.length);
    return response.reports;
  };
  const assembled = await assembleWorkspace(index, [], load);
  assert.deepEqual(sizes, [20, 20, 1]);
  assert.equal(assembled.reports.every(isSummary), true);
  assert.deepEqual(assembled.reports.map(item => item.id), full.reports.map(item => item.id));
  assert.deepEqual(assembled.activity, full.activity);
  const now = Date.now();
  function totals(snapshot: WorkspaceSnapshot) {
    const { pending, violations, access, addedSkills, violationTrend, high } = dashboardSummary(snapshot, now);
    return { pending, violations, access, addedSkills, violationTrend, high };
  }
  assert.deepEqual(totals(assembled), totals(full));
  assert.deepEqual(workspaceAccessPaths(assembled, null), workspaceAccessPaths(full, null));
  for (const metric of ["inspections", "violations", "credentials", "resolved"] as const) {
    assert.deepEqual(activityPoints(assembled.reports, metric), activityPoints(full.reports, metric));
  }
  const detailed = await store.report(workspace, baseline.id);
  assert.ok(detailed && !isSummary(detailed));
  assert.equal(exportJson(detailed), exportJson(baseline));
  assert.equal(exportMarkdown(detailed), exportMarkdown(baseline));
  assert.deepEqual(compareReports(detailed, latest), compareReports(baseline, latest));
  await store.saveDecision(workspace, latest.id, { action: "acknowledged", reason: "Confirmed." });
  const fresh = await store.index(workspace, stamp);
  assert.ok("workspace" in fresh);
  const updated = await assembleWorkspace(fresh, assembled.reports, load);
  assert.equal(updated.decisions[latest.id]?.action, "acknowledged");
  assert.deepEqual(sizes, [20, 20, 1], "a decision should not re-download history");
  await assembleWorkspace(fresh, assembled.reports.slice(1), load);
  assert.deepEqual(sizes, [20, 20, 1, 1]);
  await assert.rejects(assembleWorkspace(fresh, [], async () => []), ChangedIndex);
}
