import { hasPartialCoverage } from "./evaluation";
import type { Finding, Report } from "./model";
import { isDemoReport, reportScopeKey } from "./workspace";

export type ActivityPeriod = 1 | 7 | 30 | 90;
export type ActivityMetric = "inspections" | "violations" | "credentials" | "resolved";
type ActivityPoint = { createdAt: string; count?: number };

export function isSavedInspection(report: Report) {
  return report.execution === "completed" && !isDemoReport(report) &&
    !report.id.startsWith("preview-") && Number.isFinite(Date.parse(report.createdAt));
}

function flagged(finding: Finding) {
  return finding.status === "violation" || finding.status === "review";
}

// A closed review alone is not evidence of a change in the scanned source.
// Count only previously flagged observations in files the rescan still covered.
function noLongerFlagged(before: Report, after: Report) {
  if (Date.parse(before.createdAt) >= Date.parse(after.createdAt) ||
    hasPartialCoverage(before) || hasPartialCoverage(after) ||
    before.engine !== after.engine || before.ruleset !== after.ruleset ||
    JSON.stringify(before.policy) !== JSON.stringify(after.policy) ||
    before.findings.some(f => !f.fingerprint) || after.findings.some(f => !f.fingerprint)) return null;

  const covered = new Set(after.coverage.analyzedFiles);
  const remaining = new Map<string, number>();
  for (const { status, fingerprint } of after.findings) {
    if (status === "match" || !fingerprint) continue;
    remaining.set(fingerprint, (remaining.get(fingerprint) ?? 0) + 1);
  }
  let count = 0;
  for (const finding of before.findings) {
    if (!flagged(finding) || !finding.fingerprint || !covered.has(finding.file)) continue;
    const present = remaining.get(finding.fingerprint) ?? 0;
    if (present) remaining.set(finding.fingerprint, present - 1);
    else count++;
  }
  return count;
}

export function activityPoints(reports: readonly Report[], metric: ActivityMetric): ActivityPoint[] {
  const scans = reports.filter(isSavedInspection);
  if (metric !== "resolved") return scans.map(({ createdAt, findings }) => ({
    createdAt,
    count: metric === "inspections" ? 1 : findings.filter(finding =>
      metric === "violations" ? finding.status === "violation" : (finding.credential || finding.credentialSource) && flagged(finding)).length,
  }));

  // Include scans before the displayed window so its first rescan has a predecessor.
  const previous = new Map<string, Report>();
  const points: ActivityPoint[] = [];
  for (const scan of scans.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))) {
    const key = JSON.stringify([reportScopeKey(scan), scan.requestedRef ?? "", scan.importedFrom?.provenance]);
    const before = previous.get(key);
    previous.set(key, scan);
    if (!before) continue;
    const count = noLongerFlagged(before, scan);
    if (count !== null) points.push({ createdAt: scan.createdAt, count });
  }
  return points;
}

const twoHours = 2 * 60 * 60 * 1000;
const daysPerBucket = { 7: 1, 30: 3, 90: 6 } as const;

function bucketStarts(now: number, days: ActivityPeriod): number[] {
  if (days === 1) {
    return Array.from({ length: 12 }, (_, index) => now - (12 - index) * twoHours);
  }

  const span = daysPerBucket[days];
  return Array.from({ length: days / span }, (_, index) => {
    const day = new Date(now);
    day.setDate(day.getDate() - (days - 1) + index * span);
    return day.setHours(0, 0, 0, 0);
  });
}

function countTicks(peak: number): number[] {
  const target = Math.max(1, peak / 4);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 5, 10].map(factor => factor * magnitude).find(value => value >= target)!;
  const intervals = Math.max(1, Math.ceil(peak / step));
  return Array.from({ length: intervals + 1 }, (_, index) => index * step);
}

export function inspectionActivity(points: readonly ActivityPoint[], now: number, days: ActivityPeriod) {
  const starts = bucketStarts(now, days);
  const buckets = starts.map((start, index) => ({ start, end: starts[index + 1] ?? now, count: 0 }));
  let total = 0, observations = 0;

  for (const { createdAt, count = 1 } of points) {
    const time = Date.parse(createdAt);
    if (!Number.isFinite(time) || time < starts[0] || time > now) continue;
    // At a shared boundary the observation belongs to the interval that just started.
    const bucket = buckets.findLast(interval => time >= interval.start)!;
    bucket.count += count;
    total += count;
    observations++;
  }

  return { buckets, total, observations, ticks: countTicks(Math.max(...buckets.map(bucket => bucket.count))) };
}
