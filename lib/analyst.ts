import { compareAccess } from "./baseline-changes";
import { capabilityAssessments } from "./capabilities";
import { evaluateObservation, hasPartialCoverage, policyResult } from "./evaluation";
import { inventoryRequest } from "./installed/inventory";
import { operationLabels, type Finding, type Report } from "./model";

export const analystQuestions = {
  summary: "What does the evidence show?",
  credentials: "Where are credentials sent?",
  policy: "Why did the policy flag this skill?",
  changes: "What capabilities changed between these snapshots?",
  wallet: "What wallet operations were detected?",
  coverage: "What could the analyzer miss?",
  restrictions: "Which policy restrictions should I review?",
} as const;

type Topic = keyof typeof analystQuestions | "unknown";
export interface AnswerEvidence {
  id: string; reportId: string; findingId: string; file: string; line: number; explanation: string;
}
export interface AnalystAnswer {
  source: "local" | "provider"; conclusion: string; evidence: AnswerEvidence[];
  uncertainties: string[]; nextSteps: string[]; notice?: string;
}

export interface RankingInput {
  topic: Topic;
  coverage: "partial" | "evaluated";
  facts: { id: string; operation: Finding["operation"]; outcome: Finding["status"]; newToComparison: boolean;
    destination: "resolved" | "unknown" | "inapplicable"; credential: boolean; placement: string | null }[];
}

function topicFor(question: string): Topic {
  if (/restrict|tighten|limit.*polic|policy.*restrict/i.test(question)) return "restrictions";
  if (/chang|added|new|compar|difference|update/i.test(question)) return "changes";
  if (/wallet|blockchain|token approval|signing|transaction/i.test(question)) return "wallet";
  if (/coverage|miss|uncertain|unsupported|gap/i.test(question)) return "coverage";
  if (/polic|flag|denied|violation/i.test(question)) return "policy";
  if (/credential|destination|key|token|origin|sent|network/i.test(question)) return "credentials";
  if (/summary|summari[sz]e|evidence|overview|explain|findings|capabilit|access/i.test(question)) return "summary";
  return "unknown";
}

export function sensitiveQuestion(question: string) {
  return /(?:-----BEGIN |\bBearer\s+\S+|\b(?:password|secret|token|api[_ -]?key)\s*[:=]\s*\S|(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|xox[baprs]-)[a-z\d_-]{7,}|AKIA[A-Z0-9]{16}|[A-Za-z0-9_+/-]{36,}|\beyJ[\w.-]+\.[\w.-]+)/i.test(question);
}

const walletOps = new Set(["wallet_access", "signature", "contract_read", "contract_write", "transaction", "token_approval", "client_initialization"]);
const priority = { violation: 0, review: 1, unconfigured: 2, match: 3 };
const outcomes = { violation: "denied", review: "requires review", unconfigured: "unevaluated", match: "allowed within evaluated scope" };
const coverageNext = "Open Coverage to inspect skipped files, unresolved destinations, parse failures and analysis limits.";

function explanation(finding: Finding, report: Report, changed: boolean) {
  const observation = inventoryRequest(finding);
  const action = operationLabels[finding.operation];
  const parts = [changed ? "New or changed access" : "Recorded access", action];
  if (observation.credential) parts.push(observation.credential);
  if (finding.operation === "external_api") parts.push(finding.destination ? observation.destination ?? "redacted origin" : "unknown destination");
  if (observation.placement) parts.push(observation.placement + " placement");
  if (finding.operation === "instruction_review") parts[0] = "Inferred Markdown instruction";
  const rebuilt = evaluateObservation(finding, report.policy);
  // Only use first-party descriptions of the rule. Imported report narratives
  // may contain instructions, private policy names or arbitrary text.
  const rationale = rebuilt.status === finding.status ? rebuilt.impact : "The recorded outcome differs from evaluation with the current engine.";
  return parts.join(" · ") + ". Recorded outcome: " + outcomes[finding.status] + ". " + rationale;
}

export function analyzeEvidence(report: Report, before: Report | null, question: string) {
  const topic = topicFor(question);
  const partial = hasPartialCoverage(report);
  const changes = before ? compareAccess(before, report).changes : [];
  const changed = new Set(changes.flatMap(item => item.after ? [item.after.id] : []));
  const removed = changes.filter(item => item.kind === "removed" && item.before).map(item => item.before!);
  const named = [...question.matchAll(/\b[A-Z][A-Z_\d]*_[A-Z_\d]+\b/g)].map(match => match[0]);
  let candidates = report.findings.filter(finding => {
    if (topic === "unknown") return false;
    if (topic === "wallet") return walletOps.has(finding.operation);
    if (topic === "credentials") return Boolean(finding.credential || finding.credentialSource || finding.operation === "external_api") &&
      (!named.length || named.includes(finding.credential ?? finding.credentialSource?.reference ?? ""));
    if (topic === "changes") return changed.has(finding.id);
    if (topic === "coverage") return finding.operation === "external_api" && !finding.destination;
    return true;
  }).sort((a, b) => priority[a.status] - priority[b.status] || a.id.localeCompare(b.id));
  const count = candidates.length;
  candidates = candidates.slice(0, 6);
  const evidence: AnswerEvidence[] = [];
  const facts: RankingInput["facts"] = [];
  function add(f: Finding, snapshot: Report, removedUse: boolean) {
    const id = "E" + (evidence.length + 1);
    const newToComparison = snapshot === report && changed.has(f.id);
    const file = f.file.length <= 300 && f.file.split("/").every(part => /^[-.\w ]{1,80}$/.test(part) && part !== ".." && part !== ".") &&
      !sensitiveQuestion(f.file) ? f.file : "[source location withheld]";
    evidence.push({ id, reportId: snapshot.id, findingId: f.id, file, line: f.line,
      explanation: (removedUse ? "Previously observed in the base snapshot. " : "") + explanation(f, snapshot, newToComparison) });
    facts.push({ id, operation: f.operation, outcome: f.status, newToComparison,
      destination: f.operation === "external_api" ? f.destination ? "resolved" : "unknown" : "inapplicable",
      credential: Boolean(f.credential || f.credentialSource), placement: f.placement });
  }
  for (const f of candidates) add(f, report, false);
  if (topic === "changes" && before) for (const f of removed.slice(0, 6 - evidence.length)) add(f, before, true);

  const uncertainties: string[] = [];
  if (partial || (before && hasPartialCoverage(before))) uncertainties.push("Coverage is partial. Missing observations can reflect an analysis limit.");
  if (report.coverage.unresolvedDestinations.length) uncertainties.push("At least one destination depends on runtime input.");
  if (report.provenance === "imported" || before?.provenance === "imported") uncertainties.push("Imported observations are claims from the supplied report.");
  if (!report.policy) uncertainties.push("No policy was recorded for the selected snapshot.");
  if (!uncertainties.length) uncertainties.push("Static source analysis cannot establish which operations ran.");
  const nextSteps = [topic === "coverage" ? coverageNext : "Open the cited source locations and review them against the intended task."];
  let conclusion = "";
  if (topic === "changes") conclusion = before ? `${changed.size} added or changed access pattern${changed.size === 1 ? "" : "s"} and ${removed.length} removed pattern${removed.length === 1 ? "" : "s"} in the compared snapshots.`
    : "Select a base snapshot to identify changes.";
  else if (topic === "coverage") conclusion = `${report.coverage.analyzedFiles.length} files analyzed, ${report.coverage.unsupportedFiles.length} unsupported and ${report.coverage.parseFailures.length} parse failures.`;
  else if (topic === "policy") conclusion = "Recorded policy result: " + policyResult(report) + ".";
  else if (topic === "unknown") conclusion = "The report cannot answer that question. Choose a question about access, policy, changes or coverage.";
  else if (topic === "restrictions") {
    conclusion = "Review the capabilities and credential mappings exercised by this snapshot.";
    if (report.findings.some(f => f.credential && f.operation === "external_api")) nextSteps.push("Restrict credential uses to the required origin, request method and placement.");
    if (report.findings.some(f => walletOps.has(f.operation))) nextSteps.push("Review policy rules for signing, approval and transaction operations separately.");
    if (report.coverage.unresolvedDestinations.length) nextSteps.push("Require review or denial for unresolved destinations.");
  } else if (topic === "credentials") conclusion = `${count} matching credential references or request observations. Each citation identifies its source location.`;
  else if (topic === "wallet") conclusion = count ? `${count} wallet-related observations in the evaluated source.` : "No wallet-related operation was recorded within the supported checks.";
  else conclusion = `${report.findings.length} observations. Recorded policy result: ${policyResult(report)}.`;
  if (topic === "changes" && before) {
    const previous = new Set(before.declaration ?? []);
    const added = report.declaration?.filter(key => !previous.has(key));
    if (added?.length && before.declaration) conclusion += " Newly declared: " + added.map(key => operationLabels[key]).join(", ") + ".";
  }
  if (topic === "changes" || topic === "restrictions") {
    if (capabilityAssessments(report, partial).some(item => item.status === "Unknown")) uncertainties.push("Some author declarations are unknown or ambiguous.");
  }
  if (count + (topic === "changes" ? removed.length : 0) > evidence.length) uncertainties.push(`Showing ${evidence.length} representative evidence items. See the report for the full inventory.`);
  if (!evidence.length && topic !== "unknown" && topic !== "coverage" && topic !== "changes") uncertainties.push("No matching file and line citation is available in this report.");
  const answer: AnalystAnswer = { source: "local", conclusion, evidence, uncertainties, nextSteps };
  const ranking: RankingInput = { topic, coverage: partial ? "partial" : "evaluated", facts };
  return { answer, ranking };
}
