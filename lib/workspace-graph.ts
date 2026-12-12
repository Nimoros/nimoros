import { graphOperation, graphDestination } from "./access-graph";
import { type AccessOperation, type WorkspaceSnapshot } from "./model";
import type { InventoryState } from "./installed/inventory";
import { isDemoReport } from "./workspace";

export type SnapshotKind = "Installed" | "Reviewed" | "Upstream" | "Saved";

export interface AccessPath {
  id: string;
  skill: string;
  project: string;
  device: string;
  kinds: SnapshotKind[];
  version: string;
  observedAt: string;
  operation: AccessOperation;
  request: string;
  credential: string;
  placement: string;
  destination: string;
  file: string;
  line: number;
  href: string;
}

export function workspaceAccessPaths(workspace: WorkspaceSnapshot, inventories: InventoryState | null): AccessPath[] {
  const paths: AccessPath[] = [];
  const projects = new Map(workspace.projects.map(item => [item.id, item.name]));
  const baselines = new Set(workspace.baselines.map(item => item.reportId));
  for (const report of workspace.reports) {
    if (isDemoReport(report)) continue;
    const kinds: SnapshotKind[] = [];
    // Imported reviews are supplied as part of a document. Only a local
    // baseline selection identifies one of those as a reviewed snapshot.
    if (baselines.has(report.id) || (report.provenance !== "imported" && workspace.decisions[report.id]?.action === "acknowledged")) kinds.push("Reviewed");
    if (report.provenance === "repository" && report.revision) kinds.push("Upstream");
    if (!kinds.length) kinds.push("Saved");
    for (const finding of report.findings) {
      if (finding.operation === "instruction_review") continue;
      const destination = graphDestination({ operation: finding.operation, destination: finding.destination ?? null }) ?? "—";
      paths.push({
        id: JSON.stringify([report.id, finding.id]), skill: report.name, project: projects.get(report.projectId) ?? report.name,
        kinds, device: "Workspace report", version: report.version, observedAt: report.createdAt,
        operation: finding.operation, request: [finding.method, graphOperation(finding)].filter(Boolean).join(" · "),
        credential: finding.credential ?? finding.credentialSource?.reference ?? "—", placement: finding.placement ?? "—", destination,
        file: finding.file, line: finding.line, href: "/app/reports/" + encodeURIComponent(report.id) + "?" +
          new URLSearchParams({ tab: "evidence", finding: finding.id }),
      });
    }
  }
  for (const { inventory, deviceId } of inventories?.observations ?? []) {
    for (const skill of inventory.skills) {
      const project = workspace.projects.find(item => skill.source && item.repository === skill.source)?.name ?? skill.source ?? "Local skills";
      for (const [index, finding] of (skill.findings ?? []).entries()) {
        if (finding.operation === "instruction_review") continue;
        paths.push({
          id: JSON.stringify([deviceId, skill.id, index]), skill: skill.name, kinds: ["Installed"], version: skill.integrity,
          observedAt: skill.observedAt, project, device: deviceId === "import" ? "File import" : "Device " + deviceId.slice(-8),
          operation: finding.operation, request: [finding.method, graphOperation(finding)].filter(Boolean).join(" · "),
          credential: finding.credential ?? "Unknown", placement: finding.placement ?? "—", destination: graphDestination({ operation: finding.operation, destination: finding.destination ?? null }) ?? "—",
          file: finding.file, line: finding.line, href: "/app/installed?" + new URLSearchParams({ skill: skill.id, device: deviceId, observed: skill.observedAt, evidence: String(index) }),
        });
      }
    }
  }
  return paths.sort((left, right) => right.observedAt.localeCompare(left.observedAt) || left.id.localeCompare(right.id));
}

export const accessFields = ["skill", "credential", "request", "placement", "destination"] as const;
export type AccessField = (typeof accessFields)[number];
export function groupedPaths(paths: AccessPath[]) {
  const columns = accessFields.map(field => ({ field, labels: [...new Set(paths.map(row => row[field]))] }));
  const edges = new Map<string, { column: number; from: number; to: number }>();
  for (const row of paths) {
    for (let index = 1; index < columns.length; index++) {
      const left = columns[index - 1], right = columns[index];
      const from = left.labels.indexOf(row[left.field]), to = right.labels.indexOf(row[right.field]);
      edges.set(JSON.stringify([index, from, to]), { column: index - 1, from, to });
    }
  }
  return { columns, edges: [...edges.values()] };
}
