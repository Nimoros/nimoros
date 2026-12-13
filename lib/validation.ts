import { normalizeReportEngine } from "./analysis/engine";
import { exactOrigin, validatePolicy } from "./evaluation";
import { operationLabels, type AccessOperation, type AllowedUse, type Coverage, type Decision, type Finding, type Policy, type Report, type WorkspaceSettings } from "./model";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === "string" && value.length <= 32000;
const nonempty = (value: unknown): value is string => string(value) && value.trim().length > 0;
const short = (value: unknown): value is string => nonempty(value) && value.length <= 512;
const positiveInt = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const oneOf = (value: unknown, choices: readonly string[]) => typeof value === "string" && choices.includes(value);
const list = (value: unknown, check: (item: unknown) => boolean): value is unknown[] =>
  Array.isArray(value) && value.length <= 2000 && value.every(check);
const operations = Object.keys(operationLabels) as AccessOperation[];
const operation = (value: unknown) => oneOf(value, operations);
const placement = (value: unknown) => oneOf(value, ["authorization", "header", "query", "body"]);
const choice = (value: unknown) => oneOf(value, ["allow", "deny", "review"]);
const provenance = (value: unknown) => oneOf(value, ["repository", "local", "zip", "imported", "sample", "demo"]);
const optional = (value: unknown, check: (item: unknown) => boolean) => value === undefined || check(value);
const credentialSource = (value: unknown) => record(value) && short(value.reference) &&
  oneOf(value.provider, ["process.env", "Bun.env", "Deno.env", "import.meta.env", "environment"]) && short(value.file) && positiveInt(value.line) && optional(value.endLine, positiveInt);
export const validDate = (value: unknown): value is string => short(value) &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));

export function isPolicy(value: unknown): value is Policy {
  if (!record(value) || !short(value.name) || !positiveInt(value.version) || !record(value.operations) ||
    !choice(value.operations.external_api) || !choice(value.operations.transaction) ||
    !Object.entries(value.operations).every(([key, item]) => operation(key) && choice(item)) || !optional(value.defaultDecision, choice) ||
    !oneOf(value.unresolved, ["review", "deny"]) || !list(value.credentials, c =>
      record(c) && short(c.reference) && list(c.origins, short) && list(c.placements, placement) &&
      optional(c.allowedUses, uses => list(uses, use => record(use) && short(use.origin) && placement(use.placement) &&
        optional(use.method, short) && optional(use.headerName, short))))) return false;
  return !validatePolicy(value as unknown as Policy).length;
}

export function isDecision(value: unknown): value is Decision {
  return record(value) && oneOf(value.action, ["acknowledged", "changes-requested", "deferred", "suppressed"]) &&
    nonempty(value.reason) && value.reason.length <= 4000 && optional(value.recordedAt, validDate) &&
    optional(value.expiresAt, validDate) && optional(value.actor, short);
}

function relativeEvidenceFile(value: unknown) {
  return short(value) && !/[\\:\u0000-\u001f\u007f]/.test(value) && value.split("/").every(part => part && part !== "." && part !== "..");
}

function authorStatement(value: unknown) {
  return record(value) && relativeEvidenceFile(value.file) && positiveInt(value.line) &&
    optional(value.operations, item => item === null || list(item, operation)) &&
    optional(value.toolPreapproval, item => Array.isArray(item) && item.length <= 20 && item.every(tool => typeof tool === "string" && /^[A-Za-z ]{1,32}$/.test(tool))) &&
    optional(value.credentialDestinations, item => item === null || Array.isArray(item) && item.length <= 64 && item.every(use =>
      record(use) && typeof use.reference === "string" && /^[A-Z_][A-Z0-9_]{0,79}$/.test(use.reference) && short(use.origin) && !!exactOrigin(use.origin)));
}

function isFinding(f: unknown): boolean {
  return record(f) && short(f.id) && operation(f.operation) && (f.credential == null || short(f.credential)) &&
    (f.destination == null || (short(f.destination) && !!exactOrigin(f.destination))) &&
    (f.placement == null || (short(f.credential) && placement(f.placement))) && short(f.file) && positiveInt(f.line) && string(f.code) &&
    nonempty(f.confidence) && short(f.title) && oneOf(f.status, ["match", "review", "violation", "unconfigured"]) &&
    short(f.rule) && nonempty(f.impact) && short(f.policyReference) && optional(f.api, short) && optional(f.method, short) &&
    optional(f.headerName, short) && optional(f.fingerprint, short) && optional(f.endLine, positiveInt) &&
    optional(f.instructionChain, chain => Array.isArray(chain) && chain.length <= 5 && chain.every(relativeEvidenceFile)) &&
    optional(f.ruleId, short) && optional(f.ruleVersion, positiveInt) && optional(f.reviewAction, short) &&
    optional(f.severity, value => oneOf(value, ["info", "low", "medium", "high"])) && optional(f.credentialSource, credentialSource) &&
    optional(f.endpoint, endpoint => record(endpoint) && short(endpoint.method) && short(endpoint.path) &&
      /^\/(?:\{segment\}|\/)*$/.test(endpoint.path));
}

function isCoverage(value: unknown): value is Coverage {
  return record(value) && ["analyzedFiles", "unsupportedFiles", "parseFailures", "unresolvedDestinations", "limits"]
    .every(key => list(value[key], nonempty)) && optional(value.excludedFiles, files => list(files, nonempty)) &&
    optional(value.languages, languages => list(languages, item => record(item) && short(item.name) &&
      positiveInt(item.files) && oneOf(item.method, ["syntax", "patterns", "generic"])));
}

function pick<T extends object, K extends keyof T>(value: T, keys: K[]): Pick<T, K> {
  return Object.fromEntries(keys.map(key => [key, value[key]])) as Pick<T, K>;
}

export function normalizePolicy(p: Policy): Policy {
  return {
    ...pick(p, ["version", "unresolved"]), name: p.name.trim(),
    ...(p.defaultDecision ? { defaultDecision: p.defaultDecision } : {}),
    operations: Object.fromEntries(operations.filter(key => p.operations[key]).map(key => [key, p.operations[key]])) as Policy["operations"],
    credentials: p.credentials.map(c => ({
      reference: c.reference.trim(), origins: [...new Set(c.origins.map(origin => exactOrigin(origin.trim())!))], placements: [...new Set(c.placements)],
      ...(c.allowedUses ? { allowedUses: c.allowedUses.map(use => ({
        origin: exactOrigin(use.origin.trim())!, placement: use.placement,
        ...(use.method ? { method: use.method.toUpperCase() } : {}),
        ...(use.headerName ? { headerName: use.headerName.toLowerCase() } : {}),
      })) } : {}),
    })),
  };
}

const wireOperations: Record<string, AccessOperation> = {
  "network.request": "external_api", "environment.read": "environment_read", "wallet.sign": "signature",
  "wallet.sendTransaction": "transaction", "process.spawn": "process_execution", "filesystem.read": "filesystem_read",
  "filesystem.write": "filesystem_write", "contract.read": "contract_read", "contract.write": "contract_write",
};

export function parsePolicy(json: string): Policy {
  if (json.length > 512 * 1024) throw new Error("Choose a policy smaller than 512 KB.");
  let input: unknown;
  try { input = JSON.parse(json); } catch { throw new Error("The policy is not valid JSON."); }
  if (record(input) && input.schemaVersion === "flowmead.policy/v1" && record(input.operations) && Array.isArray(input.credentials)) {
    const choices = Object.fromEntries(Object.entries(input.operations).map(([key, value]) => [wireOperations[key] ?? key, value]));
    const fallback = input.defaultDecision ?? "review";
    input = { ...input, version: input.version ?? 1, unresolved: input.unresolved ?? input.unknowns ?? "review",
      operations: { external_api: fallback, transaction: fallback, ...choices },
      credentials: input.credentials.map(mapping => {
        if (!record(mapping) || !record(mapping.source) || mapping.source.kind !== "environment" ||
          !Array.isArray(mapping.allowedUses) || mapping.allowedUses.length === 0 || (mapping.otherwise && mapping.otherwise !== "deny")) return null;
        const allowedUses = mapping.allowedUses.map(use => record(use) && use.placement === "header" &&
          typeof use.headerName === "string" && use.headerName.toLowerCase() === "authorization"
          ? { ...use, placement: "authorization" } : use) as AllowedUse[];
        return { reference: mapping.source.name, origins: allowedUses.map(use => use?.origin),
          placements: allowedUses.map(use => use?.placement), allowedUses };
      }) };
  }
  if (!isPolicy(input)) throw new Error("The policy needs supported operations, exact origins, and valid credential rules.");
  return normalizePolicy(input);
}

export function isWorkspaceSettings(value: unknown): value is WorkspaceSettings {
  return record(value) && oneOf(value.theme, ["system", "light", "dark"]) && oneOf(value.motion, ["system", "reduced"]) &&
    oneOf(value.density, ["comfortable", "compact"]) && [10, 20, 50].includes(value.pageSize as number) &&
    oneOf(value.exportFormat, ["json", "markdown"]);
}

function redactExcerpt(value: string) {
  const quotes = new Set(["'", '"', String.fromCharCode(96)]);
  let result = "";
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (!quotes.has(character)) { result += character; continue; }
    const start = index + 1;
    let close = start;
    while (close < value.length && value[close] !== character) {
      close += value[close] === "\\" ? 2 : 1;
    }
    const literal = value.slice(start, close);
    let display = "[literal]";
    try {
      const url = new URL(literal);
      if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) display = url.origin;
    } catch { /* Imported excerpts keep a placeholder for arbitrary string values. */ }
    result += JSON.stringify(display);
    index = close;
  }
  return result.replace(/\bBearer\s+[A-Za-z\d._~+/-]{5,}={0,2}/gi, "Bearer [redacted]");
}

export function parseReport(json: string): { report: Report; decision: Decision | null; findingDecisions: Record<string, Decision> } {
  if (json.length > 2 * 1024 * 1024 || new Blob([json]).size > 2 * 1024 * 1024) throw new Error("Choose a report smaller than 2 MB.");
  let value: unknown;
  try { value = JSON.parse(json); } catch { throw new Error("This file is not valid JSON."); }
  if (!record(value) || value.schemaVersion !== 1) throw new Error("Choose a report JSON with schemaVersion 1. A report exported from this workspace is supported.");
  if (![value.id, value.projectId, value.name, value.source, value.version, value.engine, value.ruleset].every(short) ||
    !validDate(value.createdAt) || !oneOf(value.execution, ["completed", "running", "failed", "cancelled"]) ||
    !provenance(value.provenance) || !(value.declaration == null || list(value.declaration, operation)) ||
    (value.revision !== undefined && (typeof value.revision !== "string" || !/^[a-f0-9]{40}$/i.test(value.revision))) ||
    !optional(value.digest, item => typeof item === "string" && /^[a-f0-9]{64}$/i.test(item)) ||
    !optional(value.requestedRef, string) || !optional(value.scope, string) || !optional(value.declarationFile, short) ||
    !optional(value.authorStatements, items => Array.isArray(items) && items.length <= 8 && items.every(authorStatement)) ||
    !optional(value.credentialReferences, references => list(references, credentialSource)) ||
    !optional(value.dependencies, deps => record(deps) && Object.entries(deps).length <= 300 && Object.entries(deps).every(([k, v]) => short(k) && short(v))) ||
    !(value.policy == null || isPolicy(value.policy))) {
    throw new Error("Report metadata, author declaration, or policy is missing or invalid.");
  }
  if (!list(value.findings, isFinding)) throw new Error("Each finding needs an observed operation, origin or null, source location, code, confidence, and policy evidence.");
  const findings = value.findings as Finding[];
  if (new Set(findings.map(f => f.id)).size !== findings.length) throw new Error("Each finding must have a unique identifier.");
  if (!isCoverage(value.coverage)) throw new Error("Include all five coverage lists, using an empty list for a category with no entries.");
  if (findings.some(f => !value.policy && f.status !== "unconfigured" && !(f.operation === "instruction_review" && f.status === "review"))) throw new Error("Findings without a recorded project policy must have an unconfigured policy result.");
  const unknownDestinations = findings.filter(f => !f.destination && f.operation === "external_api");
  const unresolved = new Set(value.coverage.unresolvedDestinations);
  if (unknownDestinations.some(f => !unresolved.has(f.id))) throw new Error("List each unknown request destination by finding ID in coverage.unresolvedDestinations.");
  if (unknownDestinations.some(f => f.status === "match")) throw new Error("An unresolved destination cannot be recorded as a policy match.");
  if (value.importedFrom !== undefined && (!record(value.importedFrom) || !short(value.importedFrom.reportId) ||
    !short(value.importedFrom.projectId) || !provenance(value.importedFrom.provenance))) throw new Error("The original report identity is invalid.");
  if (value.decision !== undefined && value.decision !== null && !isDecision(value.decision)) throw new Error("The review decision needs a supported action and a reason of 1 to 4,000 characters.");
  const findingIds = new Set(findings.map(finding => finding.id));
  if (value.findingDecisions !== undefined && (!record(value.findingDecisions) ||
    Object.entries(value.findingDecisions).some(([id, decision]) => !findingIds.has(id) || !isDecision(decision)))) {
    throw new Error("Finding decisions must refer to findings included in the report.");
  }
  // Import only supported fields. Unknown metadata should never become hidden content in a later export.
  const input = value as unknown as Report;
  const report: Report = {
    ...pick(input, ["schemaVersion", "id", "projectId", "name", "source", "version", "engine", "ruleset", "execution", "provenance",
      "requestedRef", "scope", "digest", "declarationFile", "credentialReferences", "dependencies"]),
    ...(input.authorStatements ? { authorStatements: input.authorStatements.map(statement => ({
      ...pick(statement, ["file", "line", "operations", "toolPreapproval"]),
      ...(statement.credentialDestinations === undefined ? {} : { credentialDestinations: statement.credentialDestinations?.map(target => ({
        reference: target.reference, origin: exactOrigin(target.origin)!,
      })) ?? null }),
    })) } : {}),
    createdAt: new Date(input.createdAt).toISOString(), declaration: input.declaration ?? null,
    policy: input.policy ? normalizePolicy(input.policy) : null,
    coverage: {
      ...pick(input.coverage, ["analyzedFiles", "unsupportedFiles", "parseFailures", "unresolvedDestinations", "limits", "excludedFiles"]),
      ...(input.coverage.languages ? { languages: input.coverage.languages.map(item => pick(item, ["name", "files", "method"])) } : {}),
    },
    findings: findings.map(f => ({
      ...pick(f, ["id", "operation", "file", "line", "endLine", "confidence", "title", "status", "rule", "impact", "policyReference",
        "api", "endpoint", "credentialSource", "method", "headerName", "fingerprint", "ruleId", "ruleVersion", "severity", "reviewAction", "instructionChain"]),
      code: f.operation === "instruction_review" ? "[Instruction text withheld]" : redactExcerpt(f.code),
      destination: f.destination ? exactOrigin(f.destination) : null, credential: f.credential ?? null, placement: f.placement ?? null,
    })),
  };
  if (/^https?:\/\//i.test(report.source)) {
    try {
      const url = new URL(report.source);
      url.username = ""; url.password = ""; url.search = ""; url.hash = "";
      report.source = url.origin + (url.pathname === "/" ? "" : url.pathname);
    } catch { report.source = "[invalid source URL]"; }
  }
  if (input.revision !== undefined) report.revision = input.revision;
  if (input.importedFrom) report.importedFrom = pick(input.importedFrom, ["reportId", "projectId", "provenance"]);
  const decision = value.decision;
  const decisionFields = ["action", "reason", "actor", "recordedAt", "expiresAt"] as const;
  const reviewEntries = Object.entries(value.findingDecisions ?? {}).map(([id, review]) => [id, pick(review as Decision, [...decisionFields])]);
  return { report: normalizeReportEngine(report), decision: isDecision(decision) ? pick(decision, [...decisionFields]) : null,
    findingDecisions: Object.fromEntries(reviewEntries) };
}
