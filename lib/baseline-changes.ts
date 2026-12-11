import { compareReports, exactOrigin, hasPartialCoverage } from "./evaluation";
import { operationLabels, type Finding, type Report, type WorkspaceSnapshot } from "./model";
import { comparableReports, isDemoReport, reportScopeKey } from "./workspace";

export interface AccessChange {
  id: string;
  kind: "added" | "changed" | "removed";
  title: string;
  detail: string;
  before: Finding | null;
  after: Finding | null;
  /** An example of another use in the baseline, even when the added use has no previous counterpart. */
  relatedBefore: Finding | null;
}

export interface AccessComparison {
  baseline: Report;
  current: Report;
  changes: AccessChange[];
  notices: string[];
}

function origin(finding: Finding) {
  return finding.destination && exactOrigin(finding.destination);
}

function accessKey(finding: Finding) {
  const method = (finding.method ?? finding.endpoint?.method)?.toUpperCase();
  // A capability is independent of its line number, number of call sites and policy verdict.
  return JSON.stringify([finding.operation, finding.operation === "external_api" ? null : finding.api,
    finding.credential, finding.operation === "environment_read" && !finding.api ? finding.credentialSource?.reference : null,
    origin(finding), method, finding.endpoint?.path,
    finding.placement, finding.headerName?.toLowerCase()]);
}

function uniqueAccesses(findings: Finding[]) {
  const result = new Map<string, Finding>();
  const priority = { violation: 0, review: 1, unconfigured: 2, match: 3 };
  for (const finding of findings) {
    const key = accessKey(finding);
    const previous = result.get(key);
    if (!previous || priority[finding.status] < priority[previous.status] ||
      (finding.status === previous.status && finding.id < previous.id)) result.set(key, finding);
  }
  return result;
}

function describe(finding: Finding): string {
  if (finding.operation !== "external_api") return finding.api ?? operationLabels[finding.operation];
  const destination = origin(finding);
  const method = finding.method ?? finding.endpoint?.method;
  const request = [method, destination ? destination + (finding.endpoint?.path ?? "") : "Unresolved destination"].filter(Boolean).join(" ");
  const placement = finding.placement === "authorization" ? "Authorization header" :
    finding.placement === "header" && finding.headerName ? `Header ${finding.headerName}` : finding.placement;
  return [request, finding.credential, placement].filter(Boolean).join(" · ");
}

function newTitle(finding: Finding, knownDestination: boolean) {
  if (finding.operation === "external_api") {
    if (finding.credential && origin(finding) && !knownDestination) return "New destination for " + finding.credential;
    if (finding.credential) return "New request using " + finding.credential;
    if (!origin(finding)) return "New request with unresolved destination";
    return knownDestination ? "New request to " + origin(finding) : "New network destination";
  }
  return "New " + operationLabels[finding.operation].toLowerCase();
}

function changedTitle(before: Finding, after: Finding) {
  if (after.operation === "external_api" && after.credential) {
    return (origin(before) !== origin(after) ? "Destination changed for " : "Request changed for ") + after.credential;
  }
  return operationLabels[after.operation] + " changed";
}

function pairKey(finding: Finding, sameOrigin: boolean) {
  // Only pair replacements that can be attributed to one operation in the same source file.
  return JSON.stringify([finding.file, finding.operation, finding.credential,
    sameOrigin ? origin(finding) : null]);
}

function groupRemaining(findings: Map<string, Finding>, sameOrigin: boolean) {
  const groups = new Map<string, string[]>();
  for (const [key, finding] of findings) {
    const group = pairKey(finding, sameOrigin);
    const items = groups.get(group) ?? [];
    items.push(key);
    groups.set(group, items);
  }
  return groups;
}

function shortId(key: string) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return "access-" + (hash >>> 0).toString(36);
}

function coverageGaps(before: Report["coverage"], after: Report["coverage"]) {
  const groups = [
    ["parseFailures", "parse failure"], ["unsupportedFiles", "unsupported file"], ["excludedFiles", "excluded file"],
    ["limits", "analysis limit"],
  ] as const;
  const gaps: string[] = [];
  for (const [key, label] of groups) {
    const earlier = new Set(before[key]);
    const added = [...new Set(after[key])].filter(value => !earlier.has(value)).length;
    if (added) gaps.push(`${added} new ${label}${added === 1 ? "" : "s"}`);
  }
  const unresolved = after.unresolvedDestinations.length - before.unresolvedDestinations.length;
  if (unresolved > 0) gaps.push(`${unresolved} additional unresolved ${unresolved === 1 ? "destination" : "destinations"}`);
  return gaps;
}

export function compareAccess(baseline: Report, current: Report): AccessComparison {
  const previous = uniqueAccesses(baseline.findings);
  const next = uniqueAccesses(current.findings);
  const removed = new Map([...previous].filter(([key]) => !next.has(key)));
  const added = new Map([...next].filter(([key]) => !previous.has(key)));
  const uses = new Map<string, Finding>();
  const destinations = new Set<string>();
  for (const finding of previous.values()) {
    if (finding.operation !== "external_api") continue;
    if (finding.credential && !uses.has(finding.credential)) uses.set(finding.credential, finding);
    destinations.add(JSON.stringify([finding.credential, origin(finding)]));
  }
  const entries: { key: string; change: Omit<AccessChange, "id"> }[] = [];

  // Resolve same-origin request changes first. Ambiguous replacements stay separate additions and removals.
  for (const sameOrigin of [true, false]) {
    const oldGroups = groupRemaining(removed, sameOrigin);
    for (const [group, newKeys] of groupRemaining(added, sameOrigin)) {
      const oldKeys = oldGroups.get(group);
      if (newKeys.length !== 1 || oldKeys?.length !== 1) continue;
      const [oldKey] = oldKeys, [newKey] = newKeys;
      const before = removed.get(oldKey)!, after = added.get(newKey)!;
      entries.push({ key: JSON.stringify(["changed", oldKey, newKey]), change: {
        kind: "changed", title: changedTitle(before, after), detail: describe(before) + " → " + describe(after),
        before, after, relatedBefore: null,
      } });
      removed.delete(oldKey);
      added.delete(newKey);
    }
  }
  for (const [key, after] of added) {
    const related = after.operation === "external_api" && after.credential ? uses.get(after.credential) : undefined;
    entries.push({ key: JSON.stringify(["added", key]), change: {
      kind: "added", title: newTitle(after, destinations.has(JSON.stringify([after.credential, origin(after)]))),
      detail: describe(after), before: null, after, relatedBefore: related ?? null,
    } });
  }
  for (const [key, before] of removed) {
    entries.push({ key: JSON.stringify(["removed", key]), change: {
      kind: "removed", title: operationLabels[before.operation] + " no longer observed", detail: describe(before),
      before, after: null, relatedBefore: null,
    } });
  }

  // Sorting the full semantic key makes collision suffixes deterministic for the same evidence.
  entries.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const counts = new Map<string, number>();
  const changes = entries.map(({ key, change }) => {
    const base = shortId(key);
    const index = (counts.get(base) ?? 0) + 1;
    counts.set(base, index);
    return { ...change, id: index === 1 ? base : base + "-" + index };
  });
  const notices = compareReports(baseline, current).configurationChanges;
  if (hasPartialCoverage(baseline)) notices.push("Baseline coverage is partial. An apparent addition may have been outside the earlier analysis.");
  if (hasPartialCoverage(current)) notices.push("Current coverage is partial. A use that is no longer observed may still exist outside the analyzed source.");
  const gaps = coverageGaps(baseline.coverage, current.coverage);
  if (gaps.length) notices.push("Coverage changes since the baseline include " + gaps.join(", ") + ".");
  const analyzed = new Set(current.coverage.analyzedFiles);
  const skipped = new Set(baseline.coverage.analyzedFiles.filter(file => !analyzed.has(file))).size;
  if (skipped) notices.push(`${skipped} previously analyzed ${skipped === 1 ? "file is" : "files are"} absent from the current file coverage.`);
  return { baseline, current, changes, notices };
}

function eligible(report: Report) {
  return report.execution === "completed" && !isDemoReport(report) && !report.id.startsWith("preview-");
}

export function isNewerInspection(report: Report, baseline: Report) {
  return report.id !== baseline.id && eligible(report) && eligible(baseline) && comparableReports(report, baseline) &&
    Date.parse(report.createdAt) > Date.parse(baseline.createdAt);
}

export function baselineForReport(workspace: WorkspaceSnapshot, report: Report): Report | undefined {
  if (!eligible(report)) return;
  const ids = new Set((workspace.baselines ?? []).filter(item => item.projectId === report.projectId).map(item => item.reportId));
  return workspace.reports.find(item => ids.has(item.id) && eligible(item) && comparableReports(item, report));
}

export function latestBaselineComparisons(workspace: WorkspaceSnapshot, projectId?: string): AccessComparison[] {
  const archived = new Set(workspace.projects.filter(item => item.archived).map(item => item.id));
  const baselines = (workspace.baselines ?? []).filter(item => projectId ? item.projectId === projectId : !archived.has(item.projectId));
  if (!baselines.length) return [];
  const byId = new Map(workspace.reports.map(report => [report.id, report]));
  const latest = new Map<string, Report>();
  for (const report of workspace.reports) {
    if ((projectId && report.projectId !== projectId) || !eligible(report)) continue;
    const key = reportScopeKey(report);
    const existing = latest.get(key);
    if (!existing || Date.parse(report.createdAt) > Date.parse(existing.createdAt) ||
      (Date.parse(report.createdAt) === Date.parse(existing.createdAt) && report.id < existing.id)) latest.set(key, report);
  }
  return baselines.flatMap(item => {
    const baseline = byId.get(item.reportId);
    if (!baseline || baseline.projectId !== item.projectId) return [];
    const current = latest.get(reportScopeKey(baseline));
    return current && isNewerInspection(current, baseline) ? [compareAccess(baseline, current)] : [];
  });
}
