import type { Report } from "./model";

export type ActivityPeriod = 1 | 7 | 30 | 90;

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

export function inspectionActivity(reports: readonly Pick<Report, "createdAt">[], now: number, days: ActivityPeriod) {
  const starts = bucketStarts(now, days);
  const buckets = starts.map((start, index) => ({ start, end: starts[index + 1] ?? now, count: 0 }));
  let total = 0;

  for (const report of reports) {
    const time = Date.parse(report.createdAt);
    if (!Number.isFinite(time) || time < starts[0] || time > now) continue;
    // At a shared boundary the observation belongs to the interval that just started.
    const bucket = buckets.findLast(interval => time >= interval.start)!;
    bucket.count++;
    total++;
  }

  return { buckets, total, ticks: countTicks(Math.max(...buckets.map(bucket => bucket.count))) };
}
