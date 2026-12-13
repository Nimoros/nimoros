import { canonicalEngine } from "./analysis/engine";
import { hasPartialCoverage } from "./evaluation";
import { operationLabels, type AccessOperation, type Finding, type Report, type Severity } from "./model";
import { parseRepositoryInput } from "./repository";

export type PublicEvidence = {
  id: string;
  operation: AccessOperation;
  credentialCategory: string | null;
  domain: string | null;
  severity: Severity;
  file: string | null;
  line: number | null;
};

export interface PublicProjection {
  repository: string;
  directory: string;
  commit: string;
  scannedAt: string;
  engine: string;
  ruleset: string;
  publicRuleset: string;
  coverage: "evaluated" | "partial";
  analyzedFiles: number;
  limitations: string[];
  severity: Severity;
  permissions: AccessOperation[];
  credentialCategories: string[];
  domains: string[];
  evidence: PublicEvidence[];
}

export const publicRuleset = "nimoros-public/1";

export function publicEngine(value: unknown) {
  if (typeof value !== "string") return "Unknown";
  const engine = canonicalEngine(value);
  return /^nimoros-static\/\d{1,3}$/.test(engine) ? engine : "Unknown";
}

const rank = ["info", "low", "medium", "high"] as const;
const serviceHosts = new Set([
  "api.anthropic.com", "api.github.com", "api.openai.com", "api.resend.com", "api.stripe.com", "api.telegram.org",
  "discord.com", "hooks.slack.com", "registry.npmjs.org", "slack.com", "www.googleapis.com",
]);
const sensitiveLabel = /(?:gh[pousr]_|github_pat_|sk-(?:proj-)?[a-z\d]{6,}|akia[a-z\d]{12,}|xox[baprs]-|-----begin|[a-z\d]{32,})/i;

function acceptablePath(path: string) {
  return typeof path === "string" && path.length <= 240 && !sensitiveLabel.test(path) &&
    !/^(?:users|private|home|root|mnt|volumes|etc)\//i.test(path) && path.split("/").every(part =>
      /^[a-z\d_][a-z\d_.-]{0,63}$/i.test(part) && !part.includes("..") &&
      !/^(?:credentials|passwords?|keystores?|secrets?|id_rsa|id_ed25519)(?:\.|$)/i.test(part));
}

// Public evidence links expose only conventional source locations. The exact
// commit and public evidence ID still identify a withheld location's snapshot.
function evidenceFile(path: string, scope: string) {
  if (!acceptablePath(path) || (scope && !path.startsWith(scope + "/"))) return null;
  const parts = (scope ? path.slice(scope.length + 1) : path).split("/");
  const name = parts.pop()!;
  if (!parts.every(part => /^(src|lib|app|bin|scripts?|references?|docs?|examples?|tests?|tools?|packages?|skills?)$/i.test(part))) return null;
  if (!/^(?:SKILL\.md|flowmead\.json|(?:main|index|run|skill|client|api|mod|lib|connector|server|utils?|wallet|market|actions?|tools?|handler|review)\.(?:[cm]?[tj]sx?|py|sh|rb|go|rs|java|kt|cs|cpp|c|php|swift|md|txt))$/i.test(name)) return null;
  return path;
}

function publicDomain(origin: string | null) {
  if (!origin || typeof origin !== "string") return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" || url.origin !== origin || !serviceHosts.has(url.hostname) || url.port) return null;
    return url.hostname;
  } catch { return null; }
}

function credentialCategory(finding: Finding) {
  const value = finding.credential ?? finding.credentialSource?.reference;
  if (!value) return null;
  if (/(?:WALLET|MNEMONIC|PRIVATE_KEY)/i.test(value)) return "Wallet credential";
  if (/TOKEN|BEARER/i.test(value)) return "Token";
  if (/(?:API|ACCESS)[_-]?KEY/i.test(value)) return "API key";
  if (/PASSWORD|PASSWD/i.test(value)) return "Password";
  return "Other credential";
}

const severityByOperation: Record<AccessOperation, Severity> = {
  external_api: "low", environment_read: "low", filesystem_read: "low", filesystem_write: "medium",
  process_execution: "medium", messaging: "medium", client_initialization: "info", wallet_access: "medium",
  signature: "high", contract_read: "low", contract_write: "high", token_approval: "high", transaction: "high",
  instruction_review: "medium",
};

export function buildPublicProjection(report: Report): PublicProjection {
  if (report.provenance !== "repository" || report.importedFrom || report.execution !== "completed" ||
    !/^[a-f0-9]{40}$/.test(report.revision ?? "") || !report.source || sensitiveLabel.test(report.source)) {
    throw new Error("Publication requires a verified, completed public repository snapshot.");
  }
  const { owner, repository } = parseRepositoryInput(report.source, "");
  const origin = "https://github.com/" + owner + "/" + repository;
  if (report.source !== origin || (report.scope && !acceptablePath(report.scope))) throw new Error("This repository identity or directory cannot be published.");
  const date = new Date(report.createdAt);
  if (!Number.isFinite(date.getTime())) throw new Error("The snapshot has no valid scan time.");
  const directory = report.scope ?? "";
  const evidence: PublicEvidence[] = [];
  const permissions = new Set<AccessOperation>(), categories = new Set<string>(), domains = new Set<string>();
  const limitations = new Set<string>();
  let severity: Severity = "info";
  for (const finding of report.findings) {
    if (!Object.hasOwn(operationLabels, finding.operation)) { limitations.add("Unsupported operation excluded."); continue; }
    const operation = finding.operation;
    const credential = credentialCategory(finding);
    const domain = operation === "external_api" ? publicDomain(finding.destination) : null;
    const file = evidenceFile(finding.file, directory);
    const line = file && Number.isSafeInteger(finding.line) && finding.line > 0 && finding.line <= 1_000_000 ? finding.line : null;
    const level = operation === "external_api" && (credential || !finding.destination) ? "medium" : severityByOperation[operation];
    if (rank.indexOf(level) > rank.indexOf(severity)) severity = level;
    permissions.add(operation);
    if (credential) categories.add(credential);
    if (domain) domains.add(domain);
    if (!line) limitations.add("Some evidence locations were withheld from the public projection.");
    if (operation === "external_api" && !domain) limitations.add("Some request destinations are unresolved or outside the public domain allowlist.");
    evidence.push({ id: "E" + (evidence.length + 1), operation, credentialCategory: credential, domain, severity: level, file: line ? file : null, line });
  }
  if (report.coverage.parseFailures.length) limitations.add("Some files could not be parsed.");
  if (report.coverage.unsupportedFiles.length || report.coverage.excludedFiles?.length) limitations.add("Some files were unsupported or excluded.");
  if (report.coverage.limits.length) limitations.add("The analyzer recorded scope or resource limits.");
  if (report.coverage.unresolvedDestinations.length) limitations.add("Some request destinations depend on runtime values.");
  if (!report.coverage.analyzedFiles.length) limitations.add("No source files were analyzed.");
  limitations.add("Static source observations describe the supported checks at this commit.");
  return { repository: origin, directory, commit: report.revision!, scannedAt: date.toISOString(),
    engine: publicEngine(report.engine),
    ruleset: /^multilanguage-access\/\d{1,3}$/.test(report.ruleset) ? report.ruleset : "Unknown", publicRuleset,
    coverage: hasPartialCoverage(report) ? "partial" : "evaluated", analyzedFiles: report.coverage.analyzedFiles.length,
    limitations: [...limitations], severity, permissions: [...permissions].sort(), credentialCategories: [...categories].sort(),
    domains: [...domains].sort(), evidence };
}

export function publicBadge(projection: Pick<PublicProjection, "severity" | "coverage">) {
  // Both substitutions come from closed sets, including for legacy database rows.
  const severity = rank.find(item => item === projection.severity) ?? "unknown";
  const coverage = projection.coverage === "evaluated" ? "evaluated" : "partial";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="28" role="img" aria-labelledby="title"><title id="title">NIMOROS public severity ${severity}, coverage ${coverage}</title><rect width="250" height="28" rx="3" fill="#151515"/><g font-family="Arial,sans-serif" font-size="12" fill="#fff"><text x="10" y="18">NIMOROS</text><text x="85" y="18">${severity} severity · ${coverage}</text></g></svg>`;
}
