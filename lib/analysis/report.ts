import { evaluateObservation } from "../evaluation";
import type { Policy, Report } from "../model";
import type { RepositoryScan } from "../server/scan";
import { inspectionEngine } from "./engine";

export { inspectionEngine };
export const inspectionRuleset = "multilanguage-access/4";

export function inspectionReport(
  identity: Pick<Report, "id" | "projectId" | "name" | "source" | "version" | "provenance" | "revision" | "requestedRef" | "scope" | "digest">,
  scan: RepositoryScan,
  policy: Policy | null,
  createdAt = new Date().toISOString(),
): Report {
  return {
    schemaVersion: 1,
    ...identity,
    createdAt,
    execution: "completed",
    engine: inspectionEngine,
    ruleset: inspectionRuleset,
    declaration: scan.declaration,
    declarationFile: scan.declarationFile,
    authorStatements: scan.authorStatements,
    credentialReferences: scan.credentialReferences,
    dependencies: scan.dependencies,
    findings: scan.observations.map(observation => evaluateObservation(observation, policy)),
    coverage: scan.coverage,
    policy,
  };
}
