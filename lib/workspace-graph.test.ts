import assert from "node:assert/strict";
import { test } from "node:test";
import { marketV11 } from "./fixtures";
import { groupedPaths, workspaceAccessPaths } from "./workspace-graph";
import { emptyWorkspace } from "./workspace";
import { inventoryRequest, parseInventory } from "./installed/inventory";

test("access paths retain snapshot provenance, device identity, unresolved destinations and exact evidence links", () => {
  const upstream = { ...marketV11, id: "repo", provenance: "repository" as const, revision: "a".repeat(40) };
  const imported = { ...upstream, id: "imported-1", provenance: "imported" as const };
  const workspace = { ...emptyWorkspace, reports: [upstream, imported], baselines: [{ projectId: upstream.projectId, reportId: upstream.id, selectedAt: upstream.createdAt }],
    decisions: { [imported.id]: { action: "acknowledged" as const, reason: "Embedded claim" } } };
  const observedAt = new Date(upstream.createdAt).toISOString();
  const inventory = parseInventory({ kind: "nimoros-inventory", schemaVersion: 1, observedAt, skills: [{
    name: "Local copy", id: "one", agents: ["Local"], scope: "explicit", digest: null, integrity: "unverified", coverage: "partial",
    observedAt, findings: [{ file: "x.ts", line: 7, operation: "external_api" }],
  }] });
  const rows = workspaceAccessPaths(workspace, { devices: [], observations: [{ deviceId: "device-12345678", inventory, savedAt: upstream.createdAt }] });
  const installed = rows.find(row => row.skill === "Local copy")!;
  assert.deepEqual(installed.kinds, ["Installed"]);
  assert.equal(installed.destination, "Unknown destination");
  assert.equal(installed.device, "Device 12345678");
  const location = new URL(installed.href, "https://workspace.example");
  assert.equal(location.pathname, "/app/installed");
  assert.deepEqual(Object.fromEntries(location.searchParams), { skill: "one", device: "device-12345678", observed: observedAt, evidence: "0" });
  assert.deepEqual(rows.find(row => row.href.startsWith("/app/reports/repo?"))?.kinds, ["Reviewed", "Upstream"]);
  assert.deepEqual(rows.find(row => row.href.startsWith("/app/reports/imported-1?"))?.kinds, ["Saved"]);
  const graph = groupedPaths(rows);
  assert.ok(graph.columns.some(column => column.field === "destination" && column.labels.includes("Unknown destination")));
  assert.ok(graph.edges.length < rows.length * 4);
});

test("inventory request projection excludes sensitive destinations, values and request paths", () => {
  const base = marketV11.findings.find(f => f.operation === "external_api")!;
  const finding = { ...base, credential: "MARKET_API_KEY", placement: "authorization" as const, method: "GET", destination: "https://api.example.com" };
  assert.deepEqual(inventoryRequest(finding), { credential: "MARKET_API_KEY", destination: "https://api.example.com", method: "GET", placement: "authorization" });
  for (const destination of ["http://localhost", "http://10.0.0.1", "https://foo.internal", "https://user:pass@a.com", "https://a.com/private?token=demo"]) {
    assert.equal(inventoryRequest({ ...finding, destination }).destination, undefined);
  }
  assert.equal(inventoryRequest({ ...finding, credential: "sk-example-synthetic-token" }).credential, undefined);
});
