import { operationLabels, type AccessOperation, type AuthorStatement, type Finding, type Report } from "./model";

export type CapabilityStatus = "Matched" | "Undeclared" | "Declared but not observed" | "Conflicting" | "Unknown";

export interface CapabilityAssessment {
  key: string;
  label: string;
  status: CapabilityStatus;
  reason: string;
  declarations: AuthorStatement[];
  findings: Finding[];
}

function assessment(key: string, label: string, statements: AuthorStatement[], claims: (boolean | null)[],
  findings: Finding[], partial: boolean): CapabilityAssessment {
  let status: CapabilityStatus;
  let reason: string;
  if (!claims.length || claims.includes(null)) {
    status = "Unknown";
    reason = "An explicit, readable declaration is required for this comparison.";
  } else if (claims.includes(true) && claims.includes(false)) {
    status = "Conflicting";
    reason = "The declaration sources disagree.";
  } else if (findings.length) {
    status = claims.includes(true) ? "Matched" : "Undeclared";
    reason = claims.includes(true) ? "Static evidence corresponds to the declaration." : "Static evidence falls outside the declaration.";
  } else if (partial) {
    status = "Unknown";
    reason = "Partial coverage limits conclusions about this declared capability.";
  } else {
    status = "Declared but not observed";
    reason = "The declaration lists this capability. The supported checks found no corresponding use.";
  }
  return { key, label, status, reason, declarations: statements, findings };
}

export function capabilityAssessments(report: Report, partial: boolean): CapabilityAssessment[] {
  // Legacy reports may have an operation list without recording its source line.
  const statements = report.authorStatements ?? [];
  const operations = statements.filter(item => item.operations !== undefined);
  const rows: CapabilityAssessment[] = [];
  const observed = report.findings.filter(item => item.operation !== "instruction_review");
  const keys = new Set<AccessOperation>(observed.map(item => item.operation));
  for (const item of operations) for (const op of item.operations ?? []) keys.add(op);
  for (const op of report.declaration ?? []) keys.add(op);
  for (const key of [...keys].sort()) {
    const claims = operations.length ? operations.map(item => item.operations?.includes(key) ?? null)
      : [report.declaration?.includes(key) ?? null];
    rows.push(assessment(key, operationLabels[key], operations, claims, observed.filter(item => item.operation === key), partial));
  }

  const targets = statements.filter(item => item.credentialDestinations !== undefined);
  const uses = new Map<string, Finding[]>();
  for (const item of observed) {
    if (item.operation !== "external_api" || !item.credential) continue;
    const key = item.credential + " → " + (item.destination ?? "Unknown destination");
    const findings = uses.get(key) ?? [];
    findings.push(item);
    uses.set(key, findings);
  }
  for (const item of targets) for (const target of item.credentialDestinations ?? []) {
    const key = target.reference + " → " + target.origin;
    if (!uses.has(key)) uses.set(key, []);
  }
  for (const key of [...uses.keys()].sort()) {
    const findings = uses.get(key)!;
    const claims = targets.map(item => item.credentialDestinations?.some(target => target.reference + " → " + target.origin === key) ?? null);
    rows.push(assessment("destination:" + key, key, targets, findings.some(item => !item.destination) ? [null] : claims, findings, partial));
  }
  return rows;
}
