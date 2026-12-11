import { evaluateObservation } from "../evaluation";
import { defaultPolicy, projects, reports } from "../fixtures";
import type { Decision, Policy, Project, Report } from "../model";
import { isDecision, isPolicy, normalizePolicy, validDate } from "../validation";
import { isRecord } from "./http";

interface LegacyProject { project: Project; policies: Policy[]; reports: { report: Report; decision: Decision | null }[] }

export function legacyArchive(snapshots: string[]): LegacyProject[] {
  const archive = new Map<string, LegacyProject>();
  for (const raw of snapshots) {
    let state: unknown;
    try { state = JSON.parse(raw); } catch { continue; }
    if (!isRecord(state)) continue;
    for (const project of projects) {
      const versions = isRecord(state.policies) ? state.policies[project.id] : undefined;
      const policies = Array.isArray(versions) ? versions.filter(isPolicy).map(normalizePolicy) : [];
      const snapshots = new Map<string, { report: Report; decision: Decision | null }>();
      const decisions = isRecord(state.decisions) ? state.decisions : {};
      function archiveReport(report: Report) {
        const decision = decisions[report.id];
        snapshots.set(report.id, { report, decision: isDecision(decision) ? decision : null });
      }
      for (const fixture of reports.filter(report => report.projectId === project.id)) {
        if (isDecision(decisions[fixture.id])) archiveReport(fixture);
        if (!Array.isArray(state.runs)) continue;
        for (const run of state.runs) {
          if (!isRecord(run) || run.fixtureId !== fixture.id || !validDate(run.createdAt)) continue;
          const policy = policies.find(policy => policy.version === run.policyVersion);
          if (!policy) continue;
          archiveReport({ ...fixture, id: `${fixture.id}-policy-${policy.version}`, createdAt: new Date(run.createdAt).toISOString(), policy,
            findings: fixture.findings.map(finding => evaluateObservation(finding, policy)) });
        }
      }
      if (!snapshots.size && !policies.length) continue;
      const prior = archive.get(project.id);
      archive.set(project.id, { project: { ...project, archived: true }, policies: [...(prior?.policies ?? []), defaultPolicy, ...policies],
        reports: [...(prior?.reports ?? []), ...snapshots.values()] });
    }
  }
  return [...archive.values()];
}
