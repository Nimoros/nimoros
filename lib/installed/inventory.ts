import { operationLabels, type AccessOperation, type Finding, type Placement } from "../model";

export const inventoryLimit = 2 * 1024 * 1024;
export type Integrity = "matches" | "modified" | "missing" | "unverified";
export type InventoryCoverage = "complete" | "partial" | "unknown" | "failed";
export interface InventoryFinding {
  operation: AccessOperation;
  file: string;
  line: number;
  credential?: string;
  destination?: string;
  method?: string;
  placement?: Placement;
}

export interface InstalledSkill {
  id: string;
  name: string;
  agents: string[];
  scope: "project" | "global" | "explicit";
  digest: string | null;
  source?: string;
  directory?: string;
  sourceConfidence?: "unknown" | "lock-reference" | "git-metadata";
  externalLock?: "matches" | "modified" | "unsupported" | "unverified" | "unknown";
  integrity: Integrity;
  coverage: InventoryCoverage;
  observedAt: string;
  analyzedAt?: string;
  findings?: InventoryFinding[];
  changes?: { added: string[]; removed: string[]; changed: string[] };
  reportId?: string;
  policyResult?: "allow" | "review" | "deny" | "unconfigured" | "unknown" | "not-evaluated";
  issues?: string[];
}

export interface Inventory {
  schemaVersion: 1;
  kind: "nimoros-inventory";
  observedAt: string;
  skills: InstalledSkill[];
  issues?: string[];
}

export interface InventoryState {
  devices: { id: string; createdAt: string; lastSync: string | null; revokedAt: string | null }[];
  observations: { deviceId: string; inventory: Inventory; savedAt: string }[];
}

function invalid(): never {
  throw new Error("Choose a valid sanitized NIMOROS inventory export.");
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}

function items<T>(value: unknown, max: number, parse: (v: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > max) return invalid();
  return value.map(parse);
}

function text(value: unknown, pattern: RegExp): string {
  if (typeof value !== "string" || !pattern.test(value)) return invalid();
  // Exclude common secret-bearing filenames/labels from all exported free-text fields.
  if (/(?:gh[pousr]_|github_pat_|sk-(?:proj-)?[A-Za-z0-9]{12}|AKIA[A-Z0-9]{16}|-----BEGIN)/i.test(value)) return invalid();
  return value;
}

const secretLabel = /(?:gh[pousr]_|github_pat_|sk-(?:proj-)?[a-z\d]{12}|AKIA[A-Z0-9]{16}|xox[baprs]-|-----BEGIN)/i;
const methods = ["GET", "PUT", "POST", "DELETE", "PATCH", "HEAD", "OPTIONS"] as const;
const placements = ["authorization", "header", "query", "body"] as const;

function referenceName(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z_][A-Z_\d]{0,79}$/.test(value) && !secretLabel.test(value) &&
    !/[A-Z\d]{24,}/.test(value);
}

// Local inventories can include a public-looking hostname and scheme only. Omit
// IP literals, one-label/internal names, userinfo, paths and token-like labels.
function inventoryOrigin(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 240 || !/^https?:\/\/[a-z\d.-]+$/i.test(value) || secretLabel.test(value)) return false;
  try {
    const url = new URL(value);
    const labels = url.hostname.split(".");
    return url.origin === value && labels.length >= 2 && labels.every(label =>
      /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label) && !/[a-z\d]{24,}/i.test(label)) &&
      /^[a-z]{2,24}$/i.test(labels.at(-1)!) && !/\.(?:internal|home|local|lan|localhost|corp|private|intranet|arpa)$/i.test(url.hostname);
  } catch { return false; }
}

export function inventoryRequest(finding: Finding): Partial<InventoryFinding> {
  const ref = finding.credential ?? finding.credentialSource?.reference;
  return {
    ...(referenceName(ref) ? { credential: ref } : {}),
    ...(finding.operation === "external_api" && inventoryOrigin(finding.destination) ? { destination: finding.destination } : {}),
    ...(methods.some(method => method === finding.method) ? { method: finding.method } : {}),
    ...(finding.placement && placements.includes(finding.placement) ? { placement: finding.placement } : {}),
  };
}

function date(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) return invalid();
  return value;
}

function oneOf<const T extends string>(value: unknown, choices: readonly T[]): T {
  if (!choices.includes(value as T)) return invalid();
  return value as T;
}

function path(value: unknown) {
  const result = text(value, /^[\p{L}\p{N} _./@()-]{1,300}$/u);
  if (result.split("/").some(part => !part || part === "." || part === ".." || /^(?:\.env(?:\.|$)|\.ssh$|\.aws$)/i.test(part))
    || /^(?:Users|home|private|Volumes|mnt|etc|root)\//i.test(result)) return invalid();
  return result;
}

function issues(value: unknown) {
  return items(value, 100, issue => oneOf(issue, [
    "unreadable", "changed-during-scan", "link", "special-file", "sensitive-file", "limit", "unsupported-path",
    "duplicate-path", "missing-approval", "missing-skill", "analysis-failed", "state-excluded", "excluded-directory", "evidence-truncated",
  ]));
}

function parseSkill(value: unknown): InstalledSkill {
  const data = record(value);
  const skill: InstalledSkill = {
    id: text(data.id, /^[a-zA-Z0-9_-]{1,100}$/),
    name: text(data.name, /^[\p{L}\p{N}_ .-]{1,100}$/u),
    agents: items(data.agents, 16, agent => oneOf(agent, ["Claude Code", "Codex", "Cursor", "GitHub Copilot", "OpenClaw", "Agent Skills", "Local"])),
    scope: oneOf(data.scope, ["project", "global", "explicit"]),
    digest: data.digest === null ? null : text(data.digest, /^[a-f0-9]{64}$/),
    integrity: oneOf(data.integrity, ["matches", "modified", "missing", "unverified"]),
    coverage: oneOf(data.coverage, ["complete", "partial", "unknown", "failed"]),
    observedAt: date(data.observedAt),
  };
  if (data.source !== undefined) skill.source = text(data.source, /^https:\/\/github\.com\/[a-zA-Z0-9-]{1,39}\/[a-zA-Z0-9_.-]{1,100}$/);
  if (data.directory !== undefined) skill.directory = data.directory === "." ? "." : path(data.directory);
  if (data.analyzedAt !== undefined) skill.analyzedAt = date(data.analyzedAt);
  if (data.sourceConfidence !== undefined) skill.sourceConfidence = oneOf(data.sourceConfidence, ["lock-reference", "git-metadata", "unknown"]);
  if (data.externalLock !== undefined) skill.externalLock = oneOf(data.externalLock, ["matches", "modified", "unsupported", "unverified", "unknown"]);
  if (data.policyResult !== undefined) skill.policyResult = oneOf(data.policyResult, ["allow", "review", "deny", "unconfigured", "not-evaluated", "unknown"]);
  if (data.reportId !== undefined) skill.reportId = text(data.reportId, /^[a-zA-Z0-9_-]{1,100}$/);
  if (data.findings !== undefined) skill.findings = items(data.findings, 512, candidate => {
    const finding = record(candidate);
    if (typeof finding.operation !== "string" || !Object.hasOwn(operationLabels, finding.operation)
      || !Number.isSafeInteger(finding.line) || Number(finding.line) < 1 || Number(finding.line) > 1_000_000) return invalid();
    const item: InventoryFinding = { operation: finding.operation as AccessOperation, file: path(finding.file), line: Number(finding.line) };
    if (finding.credential !== undefined) {
      if (!referenceName(finding.credential)) return invalid();
      item.credential = finding.credential;
    }
    if (finding.destination !== undefined) {
      if (item.operation !== "external_api" || !inventoryOrigin(finding.destination)) return invalid();
      item.destination = finding.destination;
    }
    if (finding.method !== undefined) item.method = oneOf(finding.method, methods);
    if (finding.placement !== undefined) item.placement = oneOf(finding.placement, placements);
    return item;
  });
  if (data.changes !== undefined) {
    const changes = record(data.changes);
    skill.changes = { added: items(changes.added, 2048, path), removed: items(changes.removed, 2048, path), changed: items(changes.changed, 2048, path) };
  }
  if (data.issues !== undefined) skill.issues = issues(data.issues);
  return skill;
}

// Build a new allowlisted object at every boundary. No imported field is an approval record.
export function parseInventory(value: unknown): Inventory {
  const data = record(value);
  if (data.kind !== "nimoros-inventory" || data.schemaVersion !== 1) return invalid();
  const skills = items(data.skills, 256, parseSkill);
  if (skills.length !== new Set(skills.map(skill => skill.id)).size) return invalid();
  const result: Inventory = { schemaVersion: 1, kind: "nimoros-inventory", observedAt: date(data.observedAt), skills };
  if (data.issues !== undefined) result.issues = issues(data.issues);
  return result;
}
