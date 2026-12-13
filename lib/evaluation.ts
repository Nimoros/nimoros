import { capabilityAssessments } from "./capabilities";
import { operationLabels, type AccessOperation, type Comparison, type Difference, type Finding, type Observation, type Policy, type Report } from "./model";

const placements = ["authorization", "header", "query", "body"];

export function operationRule(policy: Policy, operation: AccessOperation) {
  if (operation === "instruction_review") return policy.operations.instruction_review === "deny" ? "deny" : "review";
  if (operation === "contract_write" || operation === "token_approval") {
    return policy.operations[operation] ?? policy.operations.transaction;
  }
  return policy.operations[operation] ?? policy.defaultDecision ?? "review";
}

export const httpMethods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;

export function exactOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (!/^https?:\/\//i.test(value) || !["http:", "https:"].includes(url.protocol) ||
      url.username || url.password || url.pathname !== "/" || /[@?#\\]/.test(value)) return null;
    // Only the authority and a single optional slash belong to an origin.
    if (!/^https?:\/\/[^/\s]+\/?$/i.test(value)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function validatePolicy(policy: Policy): string[] {
  const errors: string[] = [];
  if (!policy.name.trim() || policy.name.trim().length > 120) errors.push("Enter a policy name of 1 to 120 characters.");
  if (policy.operations.instruction_review === "allow") errors.push("Choose Review or Deny for inferred instructions.");
  const references = new Set<string>();
  for (const mapping of policy.credentials) {
    const reference = mapping.reference.trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(reference)) errors.push("Use a valid variable name for each credential reference.");
    if (references.has(reference)) errors.push(`Only one mapping is allowed for ${reference}.`);
    references.add(reference);
    if (!mapping.origins.length || mapping.origins.some(origin => !exactOrigin(origin.trim()))) {
      errors.push("Enter an exact HTTP or HTTPS origin for each mapping, without a path, query, or fragment.");
    }
    if (!mapping.placements.length || mapping.placements.some(p => !placements.includes(p))) {
      errors.push("Choose at least one permitted request placement for each mapping.");
    }
    const invalidUse = mapping.allowedUses?.some(use => {
      const invalidHeader = use.headerName && (!["header", "authorization"].includes(use.placement) || !/^[A-Za-z\d-]{1,80}$/.test(use.headerName));
      const invalidMethod = use.method && !httpMethods.some(method => method === use.method?.toUpperCase());
      return !exactOrigin(use.origin.trim()) || !placements.includes(use.placement) || invalidMethod || invalidHeader;
    });
    if (mapping.allowedUses && (!mapping.allowedUses.length || invalidUse)) {
      errors.push("Enter a valid origin, request method, placement, and optional header name for each allowed use.");
    }
  }
  return [...new Set(errors)];
}

export function evaluateObservation(observation: Observation, policy: Policy | null): Finding {
  const sensitive = Boolean(observation.credential || ["process_execution", "filesystem_write", "signature",
    "transaction", "contract_write", "token_approval"].includes(observation.operation));
  const result = (status: Finding["status"], title: string, rule: string, impact: string): Finding => ({
    ...observation, status, title, rule, impact,
    severity: status === "violation" ? (sensitive ? "high" : "medium") : sensitive ? "medium" : status === "match" ? "info" : "low",
    reviewAction: status === "violation" ? "Open the source and verify the use before requesting a change or editing the policy."
      : status === "match" ? "Confirm the observed use matches the skill's intended behavior."
        : "Inspect the source and resolve any unknown destination or context before accepting the finding.",
    policyReference: policy ? `${policy.name} v${policy.version} · ${rule}` : "No project policy selected",
  });
  if (observation.operation === "instruction_review") {
    const denied = policy?.operations.instruction_review === "deny";
    const finding = result(denied ? "violation" : "review", observation.api ?? "Instruction requires review",
      denied ? "operations.instruction_review" : "Instruction context requires review",
      "Following this wording could extend the skill's authority or disclose data.");
    return { ...finding, severity: denied ? "high" : "medium",
      reviewAction: "Read the instruction at the cited location. Confirm its purpose and remove or restrict it if unnecessary." };
  }
  if (!policy) return result("unconfigured", "No project policy selected", "Policy unavailable", "Review this observation against a project policy.");
  const operation = operationRule(policy, observation.operation);
  if (operation === "deny") return result("violation", "Operation outside policy", `operations.${observation.operation}`, "The observed operation is prohibited by the selected project policy.");
  const origin = observation.destination && exactOrigin(observation.destination);
  if (observation.credential) {
    const mapping = policy.credentials.find(item => item.reference === observation.credential);
    const reference = `credentials.${observation.credential}`;
    if (!mapping) return result("violation", "Credential mapping missing", reference, "The project policy has no permitted use for this credential reference.");
    if (mapping.allowedUses && origin) {
      const candidates = mapping.allowedUses.filter(use => exactOrigin(use.origin) === origin &&
        (!observation.placement || use.placement === observation.placement) &&
        (!use.method || !observation.method || use.method.toUpperCase() === observation.method) &&
        (!use.headerName || !observation.headerName || use.headerName.toLowerCase() === observation.headerName.toLowerCase()));
      if (!candidates.length) return result("violation", "Credential use outside policy", reference + ".allowedUses",
        "The destination, method, placement, or header differs from the permitted uses of this credential.");
      if (observation.placement && !candidates.some(use => (!use.method || observation.method) && (!use.headerName || observation.headerName))) {
        return result("review", "Credential use needs context", reference + ".allowedUses",
          "The request method or header name required by the policy is unresolved.");
      }
    } else if (origin && !mapping.origins.some(allowed => exactOrigin(allowed) === origin)) {
      return result("violation", "Credential outside its allowed origin", reference + ".origins", "This request could send the credential to a destination outside the project's allowed origins.");
    }
    if (!mapping.allowedUses && observation.placement && !mapping.placements.includes(observation.placement)) {
      return result("violation", "Credential placement outside policy", reference + ".placements", "The observed request placement is outside the placements permitted for this credential.");
    }
  }
  if (observation.operation === "external_api" && !origin) {
    const status = policy.unresolved === "deny" ? "violation" : "review";
    return result(status, "Unknown request destination", "destinations.unresolved", "The destination cannot be resolved from the supported source pattern. Review the configuration that supplies it.");
  }
  if (observation.credential && !observation.placement) {
    return result("review", "Unknown credential placement", `credentials.${observation.credential}.placements`, "Review the request placement before deciding whether this use meets policy.");
  }
  if (operation === "review") return result("review", "Operation requires review", `operations.${observation.operation}`, "The project requires a reviewer decision for this operation.");
  return result("match", observation.credential ? "Credential at an allowed origin" : "Operation within policy",
    observation.credential ? `credentials.${observation.credential}` : `operations.${observation.operation}`, "Within configured policy for this observed use.");
}

export function policyResult(report: Report) {
  // A coverage gap must never hide a recorded policy violation or imply a pass.
  if (report.policy && report.findings.some(item => item.status === "violation")) return "Violations found";
  if (report.policy && report.findings.some(item => item.status === "review")) return "Review required";
  if (!report.coverage.analyzedFiles.length) return "No source evaluated";
  if (!report.policy || report.findings.some(item => item.status === "unconfigured")) return "Not configured";
  if (hasPartialCoverage(report)) return "Incomplete coverage";
  return "None found in evaluated scope";
}

export function hasPartialCoverage(report: Report): boolean {
  const { unsupportedFiles, excludedFiles, parseFailures, unresolvedDestinations, limits } = report.coverage;
  return Boolean(!report.coverage.analyzedFiles.length || unsupportedFiles.length || excludedFiles?.length || parseFailures.length || unresolvedDestinations.length || limits.length || report.execution !== "completed");
}

export function coverageLabel(report: Report) {
  if (!report.coverage.analyzedFiles.length) return "No source evaluated";
  return hasPartialCoverage(report) ? "Partial coverage" : "Evaluated scope";
}

export function coverageCounts(report: Report) {
  const { analyzedFiles, unsupportedFiles, excludedFiles, parseFailures, unresolvedDestinations, limits } = report.coverage;
  return [
    `${analyzedFiles.length} ${analyzedFiles.length === 1 ? "file" : "files"} analyzed`,
    unsupportedFiles.length && `${unsupportedFiles.length} unsupported`,
    excludedFiles?.length && `${excludedFiles.length} excluded`,
    parseFailures.length && `${parseFailures.length} failed to parse`,
    unresolvedDestinations.length && `${unresolvedDestinations.length} unresolved`,
    limits.length && `${limits.length} ${limits.length === 1 ? "limit" : "limits"}`,
  ].filter(Boolean).join(" · ");
}

// A display-only review priority, independent of policy enforcement and user decisions.
export const riskWeights = { violation: 25, review: 10 };
export function staticRisk(report: Report) {
  if (!report.policy || hasPartialCoverage(report)) return null;
  let violations = 0, reviews = 0;
  for (const { status } of report.findings) {
    if (status === "unconfigured") return null;
    if (status === "violation") violations++;
    if (status === "review") reviews++;
  }
  return { violations, reviews, score: Math.min(100, violations * riskWeights.violation + reviews * riskWeights.review) };
}

function difference(before: string[], after: string[]): Difference {
  const old = new Set(before), next = new Set(after);
  return { added: [...next].filter(value => !old.has(value)).sort(), removed: [...old].filter(value => !next.has(value)).sort(), changed: [] };
}

function usesByOrigin(report: Report) {
  const groups = new Map<string, string[]>();
  for (const finding of report.findings) {
    const origin = finding.destination && exactOrigin(finding.destination);
    if (!origin) continue;
    const uses = groups.get(origin) ?? [];
    uses.push(JSON.stringify([finding.operation, finding.credential, finding.placement, finding.method, finding.headerName, finding.endpoint?.path]));
    groups.set(origin, uses);
  }
  return groups;
}

function countChanges(before: string[], after: string[]): Difference {
  const diff = difference(before, after);
  const count = (values: string[]) => {
    const counts = new Map<string, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return counts;
  };
  const old = count(before), current = count(after);
  for (const [name, n] of current) {
    const previous = old.get(name);
    if (previous && previous !== n) diff.changed.push(`${name} · ${previous} → ${n} observed uses`);
  }
  diff.changed.sort();
  return diff;
}

function stablePolicy(policy: Policy | null): string {
  if (!policy) return "";
  return JSON.stringify([policy.name, policy.version, Object.keys(operationLabels).map(key => operationRule(policy, key as AccessOperation)), policy.unresolved,
    policy.credentials.map(c => [c.reference, c.origins.map(o => exactOrigin(o) ?? o).sort(), [...c.placements].sort(),
      c.allowedUses?.map(use => JSON.stringify([exactOrigin(use.origin), use.placement, use.method, use.headerName])).sort()]).sort()]);
}

export function compareReports(before: Report, after: Report): Comparison {
  const oldOrigins = usesByOrigin(before), newOrigins = usesByOrigin(after);
  const destinations = difference([...oldOrigins.keys()], [...newOrigins.keys()]);
  for (const [origin, uses] of newOrigins) {
    const previous = oldOrigins.get(origin);
    if (previous && previous.sort().join("\n") !== uses.sort().join("\n")) destinations.changed.push(origin);
  }
  destinations.changed.sort();
  const credentials = (r: Report) => r.findings.flatMap(f => f.credential ?
    [`${f.credential} → ${(f.destination && exactOrigin(f.destination)) ?? "Unknown destination"} (${[f.method, f.placement ?? "unknown placement", f.headerName].filter(Boolean).join(" · ")})`] : []);
  const kinds = (r: Report) => r.findings.map(f => f.operation);
  const operations = countChanges(kinds(before), kinds(after));
  const endpoints = (r: Report) => r.findings.flatMap(f => f.destination && f.endpoint
    ? [`${f.endpoint.method} ${f.destination}${f.endpoint.path}`] : []);
  const declarations = difference(before.declaration ?? [], after.declaration ?? []);
  const oldDeps = before.dependencies ?? {}, newDeps = after.dependencies ?? {};
  const dependencies = difference(Object.keys(oldDeps), Object.keys(newDeps));
  dependencies.changed = Object.keys(newDeps).filter(name => Object.hasOwn(oldDeps, name) && oldDeps[name] !== newDeps[name]).sort()
    .map(name => `${name} · ${oldDeps[name]} → ${newDeps[name]}`);
  const coverageList = (report: Report) => [
    ...report.coverage.analyzedFiles.map(path => "Analyzed · " + path),
    ...report.coverage.unsupportedFiles.map(path => "Unsupported · " + path),
    ...(report.coverage.excludedFiles ?? []).map(path => "Excluded · " + path),
    ...report.coverage.parseFailures.map(path => "Parse error · " + path),
    ...report.coverage.limits.map(limit => "Limit · " + limit),
  ];
  const observed = (report: Report, match: (operation: AccessOperation) => boolean) => report.findings.filter(f => match(f.operation))
    .map(f => f.api ? `${operationLabels[f.operation]} · ${f.api}` : operationLabels[f.operation]);
  const category = (match: (operation: AccessOperation) => boolean) => countChanges(observed(before, match), observed(after, match));
  if ((before.declaration === null) !== (after.declaration === null)) declarations.changed.push(after.declaration ? "Declaration now available" : "Declaration now unavailable");
  const configurationChanges: string[] = [];
  if (before.engine !== after.engine) configurationChanges.push(`Analysis engine · ${before.engine} → ${after.engine}`);
  if (before.ruleset !== after.ruleset) configurationChanges.push(`Ruleset · ${before.ruleset} → ${after.ruleset}`);
  if (stablePolicy(before.policy) !== stablePolicy(after.policy)) {
    const label = (p: Policy | null) => p ? `${p.name} v${p.version}` : "Not configured";
    configurationChanges.push(`Project policy · ${label(before.policy)} → ${label(after.policy)}`);
  }
  if ((before.scope ?? "") !== (after.scope ?? "")) configurationChanges.push("The source scopes differ.");
  const assessments = (r: Report) => capabilityAssessments(r, hasPartialCoverage(r)).map(row => row.label + " · " + row.status);
  return { capabilityAssessments: difference(assessments(before), assessments(after)), destinations, endpoints: countChanges(endpoints(before), endpoints(after)), credentialUses: countChanges(credentials(before), credentials(after)),
    operations, declarations, dependencies, coverage: difference(coverageList(before), coverageList(after)),
    filesystem: category(operation => operation.startsWith("filesystem_")),
    processes: category(operation => operation === "process_execution"),
    web3: category(operation => ["wallet_access", "signature", "transaction", "contract_read", "contract_write", "token_approval", "client_initialization"].includes(operation)),
    configurationChanges };
}

export function validateRepository(value: string, ref: string): string | null {
  const message = "Enter a public HTTPS repository URL with a host, owner, and repository name.";
  try {
    const url = new URL(value.trim());
    const parts = url.pathname.split("/").filter(Boolean);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash ||
      !/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname) || /\.(localhost|local|internal)$/i.test(url.hostname) ||
      parts.length < 2 || parts.some(p => !/^[a-z0-9_.-]+$/i.test(p))) return message;
  } catch { return message; }
  if (!ref.trim() || ref.length > 255 || ref !== ref.trim() || /[\s~^:?*\[\\]/.test(ref) ||
    ref.includes("..") || ref.includes("@{") || ref === "@" || ref.startsWith("-") || ref.endsWith(".") ||
    ref.split("/").some(p => !p || p.startsWith(".") || p.endsWith(".lock"))) return "Enter a valid branch, tag, or commit reference.";
  return null;
}
