import type { Decision, InspectionInput, JobStatus, Policy, Report, WorkspaceSettings, WorkspaceSnapshot } from "./model";

export const defaultSettings: WorkspaceSettings = { theme: "system", motion: "system", density: "comfortable", pageSize: 10, exportFormat: "json" };
export const emptyWorkspace: WorkspaceSnapshot = {
  revision: 0, projects: [], reports: [], policies: {}, decisions: {}, policyHistory: {},
  settings: defaultSettings, activity: [], findingDecisions: {}, jobs: [], comparisons: [], baselines: [],
};

export const initialPolicy: Policy = {
  name: "Workspace review policy",
  version: 1,
  operations: { external_api: "review", transaction: "review" },
  unresolved: "review",
  credentials: [],
};

export type WorkspaceAction =
  | { action: "inspect"; repository: string; ref: string }
  | ({ action: "queue-inspection"; requestKey: string } & InspectionInput)
  | { action: "cancel-inspection"; jobId: string }
  | { action: "import"; json: string }
  | { action: "create-project"; repository: string }
  | { action: "update-project"; projectId: string; name: string; description: string; archived: boolean }
  | { action: "policy"; projectId: string; policy: Policy }
  | { action: "decision"; reportId: string; findingId?: string; decision: Decision }
  | { action: "export"; reportId: string; format: "json" | "markdown" }
  | { action: "save-comparison"; beforeId: string; afterId: string }
  | { action: "set-baseline"; projectId: string; reportId: string; expectedReportId: string | null }
  | { action: "remove-baseline"; projectId: string; reportId: string }
  | { action: "settings"; settings: WorkspaceSettings }
  | { action: "migrate-legacy"; snapshots: string[] };

export function isDemoReport(report: Report) {
  return ["sample", "demo"].includes(report.provenance) || ["sample", "demo"].includes(report.importedFrom?.provenance ?? "");
}

export function declarationStatus(report: Report, operation: Report["findings"][number]["operation"]) {
  if (operation === "instruction_review") return "Inferred instruction";
  const statements = report.authorStatements?.filter(item => item.operations !== undefined) ?? [];
  if (report.declaration === null || statements.some(item => item.operations === null)) return "Unknown";
  if (statements.some(item => item.operations?.includes(operation) !== report.declaration?.includes(operation))) return "Conflicting";
  return report.declaration.includes(operation) ? "Declared" : "Undeclared";
}

export function reportScopeKey(report: Report) {
  return JSON.stringify([report.projectId, report.provenance, report.scope ?? "", report.provenance === "repository" ? null : report.source]);
}

export function comparableReports(left: Report, right: Report) {
  return reportScopeKey(left) === reportScopeKey(right);
}

export function activeJob(status: JobStatus) {
  return status !== "completed" && status !== "failed" && status !== "cancelled";
}
