export const operationLabels = {
  instruction_review: "Inferred instruction",
  external_api: "External API request",
  environment_read: "Environment reference",
  filesystem_read: "Filesystem read",
  filesystem_write: "Filesystem write",
  process_execution: "External process",
  messaging: "Message or notification",
  client_initialization: "Web3 client initialization",
  wallet_access: "Wallet access",
  signature: "Message or typed-data signing",
  contract_read: "Contract or chain read",
  contract_write: "Contract write",
  token_approval: "Token approval",
  transaction: "Transaction operation",
} as const;

export type AccessOperation = keyof typeof operationLabels;
export type PolicyChoice = "allow" | "review" | "deny";
export type Placement = "authorization" | "header" | "query" | "body";
export type Severity = "info" | "low" | "medium" | "high";

export interface AllowedUse {
  origin: string;
  placement: Placement;
  method?: string;
  headerName?: string;
}

export interface CredentialSource {
  reference: string;
  provider: "process.env" | "import.meta.env" | "Bun.env" | "Deno.env" | "environment";
  file: string;
  line: number;
  endLine?: number;
}

export interface CredentialMapping {
  reference: string;
  origins: string[];
  placements: Placement[];
  allowedUses?: AllowedUse[];
}

export interface Policy {
  name: string;
  version: number;
  operations: Partial<Record<AccessOperation, PolicyChoice>> & Record<"external_api" | "transaction", PolicyChoice>;
  credentials: CredentialMapping[];
  unresolved: "review" | "deny";
  defaultDecision?: PolicyChoice;
}

export interface Observation {
  id: string;
  operation: AccessOperation;
  destination: string | null;
  credential: string | null;
  placement: Placement | null;
  file: string;
  line: number;
  code: string;
  confidence: string;
  api?: string;
  method?: string;
  headerName?: string;
  endpoint?: { method: string; path: string };
  credentialSource?: CredentialSource;
  endLine?: number;
  fingerprint?: string;
  ruleId?: string;
  ruleVersion?: number;
  instructionChain?: string[];
}

export type FindingStatus = "match" | "review" | "violation" | "unconfigured";

export interface Finding extends Observation {
  title: string;
  status: FindingStatus;
  rule: string;
  impact: string;
  policyReference: string;
  severity?: Severity;
  reviewAction?: string;
}

export interface Coverage {
  analyzedFiles: string[];
  unsupportedFiles: string[];
  parseFailures: string[];
  unresolvedDestinations: string[];
  limits: string[];
  excludedFiles?: string[];
  languages?: { name: string; files: number; method: "syntax" | "patterns" | "generic" }[];
}

export type ReportProvenance = "repository" | "local" | "zip" | "imported" | "sample" | "demo";

export interface AuthorStatement {
  file: string;
  line: number;
  operations?: AccessOperation[] | null;
  credentialDestinations?: { reference: string; origin: string }[] | null;
  toolPreapproval?: string[];
}

export interface Report {
  schemaVersion: 1;
  id: string;
  projectId: string;
  name: string;
  source: string;
  version: string;
  createdAt: string;
  provenance: ReportProvenance;
  importedFrom?: { reportId: string; projectId: string; provenance: ReportProvenance };
  revision?: string;
  requestedRef?: string;
  scope?: string;
  digest?: string;
  manifestDigest?: string;
  execution: "completed" | "running" | "failed" | "cancelled";
  engine: string;
  ruleset: string;
  declaration: AccessOperation[] | null;
  declarationFile?: string;
  authorStatements?: AuthorStatement[];
  credentialReferences?: CredentialSource[];
  dependencies?: Record<string, string>;
  policy: Policy | null;
  findings: Finding[];
  coverage: Coverage;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  repository?: string;
  ref?: string;
  archived?: boolean;
}

export interface Decision {
  action: "acknowledged" | "changes-requested" | "deferred" | "suppressed";
  reason: string;
  actor?: string;
  recordedAt?: string;
  expiresAt?: string;
}

export interface Difference {
  added: string[];
  removed: string[];
  changed: string[];
}

export interface Comparison {
  destinations: Difference;
  endpoints: Difference;
  credentialUses: Difference;
  operations: Difference;
  declarations: Difference;
  capabilityAssessments: Difference;
  dependencies: Difference;
  coverage: Difference;
  filesystem: Difference;
  processes: Difference;
  web3: Difference;
  configurationChanges: string[];
}

export interface WorkspaceSettings {
  theme: "system" | "light" | "dark";
  motion: "system" | "reduced";
  density: "comfortable" | "compact";
  pageSize: 10 | 20 | 50;
  exportFormat: "json" | "markdown";
}

export type ActivityKind = "inspection-started" | "inspection-failed" | "report-recorded" | "report-imported" |
  "policy-saved" | "decision-saved" | "project-created" | "project-updated" | "archive-migrated" | "report-exported" | "inspection-cancelled" | "comparison-saved" |
  "baseline-selected" | "baseline-removed";

export interface WorkspaceActivity {
  id: string;
  kind: ActivityKind;
  createdAt: string;
  label: string;
  detail?: string;
  projectId?: string;
  reportId?: string;
  repository?: string;
  ref?: string;
}

export interface PolicyVersion { policy: Policy; savedAt: string | null }

export type JobStatus = "queued" | "fetching" | "parsing" | "evaluating" | "generating" | "completed" | "failed" | "cancelled";
export interface InspectionInput { repository: string; ref: string; scope: string; policyVersion?: number }
export interface InspectionJob extends InspectionInput {
  id: string;
  status: JobStatus;
  updatedAt: string;
  projectId?: string;
  reportId?: string;
  error?: string;
}

export interface SavedComparison { id: string; beforeId: string; afterId: string; createdAt: string; difference: Comparison }

export interface AccessBaseline { projectId: string; reportId: string; selectedAt: string }

export interface WorkspaceSnapshot {
  revision: number;
  projects: Project[];
  reports: Report[];
  policies: Partial<Record<string, Policy>>;
  decisions: Partial<Record<string, Decision>>;
  policyHistory: Partial<Record<string, PolicyVersion[]>>;
  settings: WorkspaceSettings;
  activity: WorkspaceActivity[];
  findingDecisions: Partial<Record<string, Record<string, Decision>>>;
  jobs: InspectionJob[];
  comparisons: SavedComparison[];
  baselines: AccessBaseline[];
}
