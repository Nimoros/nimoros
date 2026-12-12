import assert from "node:assert/strict";
import { test } from "node:test";
import { marketV11 } from "./fixtures";
import { activityPoints, inspectionActivity, type ActivityPeriod } from "./inspection-activity";
import type { Report } from "./model";

const hour = 60 * 60 * 1000;
const reportAt = (time: number) => ({ createdAt: new Date(time).toISOString() });

const scan: Report = {
  ...marketV11, id: "previous", provenance: "repository", requestedRef: "main",
  findings: marketV11.findings.map((finding, index) => ({ ...finding, fingerprint: String(index) })),
};

test("activity metrics separate credential risks from allowed uses and exclude temporary, failed and sample scans", () => {
  const violation = scan.findings[1];
  const latest: Report = { ...scan, findings: [
    ...scan.findings,
    { ...violation, id: "other", credential: null },
    { ...violation, id: "review", status: "review" },
    { ...violation, id: "env", status: "review", credential: null, credentialSource: {
      reference: "TOKEN", provider: "process.env", file: "skill.ts", line: 1,
    } },
  ] };
  const reports: Report[] = [
    latest, marketV11, { ...scan, execution: "failed" }, { ...scan, id: "preview-transient" },
    { ...scan, provenance: "imported", importedFrom: { provenance: "demo", reportId: "demo", projectId: "demo" } },
  ];
  for (const [metric, expected] of [["inspections", 1], ["violations", 2], ["credentials", 3]] as const) {
    const activity = inspectionActivity(activityPoints(reports, metric), Date.parse(scan.createdAt), 7);
    assert.equal(activity.total, expected);
    assert.equal(activity.buckets.at(-1)?.count, expected);
    assert.equal(activity.observations, 1);
  }
});

test("resolution counts repeated fingerprints per occurrence on the rescan date, with a predecessor before the chart window", () => {
  const now = Date.parse(scan.createdAt) + 10 * 24 * hour;
  const violation = scan.findings[1];
  const earlier: Report = { ...scan, findings: [
    ...scan.findings,
    { ...violation, id: "second", line: 27 },
    { ...violation, id: "review", status: "review", fingerprint: "check" },
  ] };
  const later: Report = { ...scan, ...reportAt(now - hour), id: "next", findings: [
    { ...violation, id: "moved", line: 73 },
    { ...violation, id: "allowed", status: "match", fingerprint: "check" },
  ] };
  const repeat = { ...later, ...reportAt(now), id: "repeat" };
  const points = activityPoints([repeat, earlier, later], "resolved");
  assert.deepEqual(points, [{ createdAt: later.createdAt, count: 2 }, { createdAt: repeat.createdAt, count: 0 }]);
  const activity = inspectionActivity(points, now, 7);
  assert.equal(activity.total, 2);
  assert.equal(activity.buckets.at(-1)?.count, 2);
  assert.equal(activity.observations, 2);
});

test("resolution distinguishes no comparable scans from zero resolved findings", () => {
  const later: Report = { ...scan, ...reportAt(Date.parse(scan.createdAt) + hour), id: "next" };
  assert.equal(activityPoints([scan, later], "resolved")[0].count, 0);
  for (const changes of [
    { coverage: { ...later.coverage, limits: ["partial"] } }, { createdAt: scan.createdAt },
    { requestedRef: "other" }, { scope: "directory" }, { projectId: "other" }, { policy: null },
    { engine: "different" }, { ruleset: "changed" }, { findings: marketV11.findings },
  ]) {
    assert.deepEqual(activityPoints([scan, { ...later, findings: [], ...changes }], "resolved"), []);
  }
  const missingFile = { ...later, findings: [], coverage: { ...later.coverage, analyzedFiles: ["SKILL.md"] } };
  assert.equal(activityPoints([scan, missingFile], "resolved")[0].count, 0);
});

test("24 hours includes the window edges and assigns shared boundaries to the next interval", () => {
  const now = Date.parse("2026-12-11T12:15:30.987Z");
  const start = now - 24 * hour;
  const reports = [now, start - 1, now + 1, start + 2 * hour, start, now - 1, start + 2 * hour - 1].map(reportAt);
  const activity = inspectionActivity([...reports, { createdAt: "invalid" }], now, 1);
  assert.deepEqual(activity.buckets.map(bucket => bucket.start), Array.from({ length: 12 }, (_, i) => start + i * 2 * hour));
  assert.deepEqual(activity.buckets.map(bucket => bucket.end), Array.from({ length: 12 }, (_, i) => start + (i + 1) * 2 * hour));
  assert.deepEqual(activity.buckets.map(bucket => bucket.count), [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
  assert.equal(activity.total, 5);
});

test("calendar windows include today and continue across month and year boundaries", () => {
  const now = new Date(2026, 0, 3, 12).getTime();
  for (const [days, span] of [[7, 1], [30, 3], [90, 6]] as const) {
    const start = new Date(2026, 0, 4 - days).getTime();
    const boundary = new Date(2026, 0, 4 - days + span).getTime();
    const reports = [now + 1, start - 1, start, boundary - 1, boundary, now].map(reportAt);
    const { buckets, total } = inspectionActivity(reports, now, days);
    assert.equal(total, 4);
    assert.equal(buckets.length, days / span);
    buckets.forEach((bucket, i) => {
      assert.equal(bucket.start, new Date(2026, 0, 4 - days + i * span).getTime());
      assert.equal(bucket.end, buckets[i + 1]?.start ?? now);
    });
    assert.equal(buckets[0].count, 2);
    assert.equal(buckets[1].count, 1);
    assert.equal(buckets.at(-1)?.count, 1);
  }
  const midnight = new Date(2026, 0, 3).getTime();
  const { buckets, total } = inspectionActivity([reportAt(midnight), reportAt(midnight - 1)], midnight, 7);
  assert.equal(total, 2);
  assert.equal(buckets.at(-2)?.count, 1);
  assert.deepEqual(buckets.at(-1), { start: midnight, end: midnight, count: 1 });
});

test("local days follow daylight-saving transitions while two-hour intervals retain their duration", () => {
  const previousZone = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    for (const [month, date, hoursInDay] of [[2, 8, 23], [10, 1, 25]]) {
      const start = new Date(2026, month, date).getTime();
      const end = new Date(2026, month, date + 1).getTime();
      const now = new Date(2026, month, date + 1, 12).getTime();
      const reports = [start, end - 1, end].map(reportAt);
      const { buckets } = inspectionActivity(reports, now, 7);
      assert.equal(end - start, hoursInDay * hour);
      assert.deepEqual(buckets.at(-2), { start, end, count: 2 });
      assert.deepEqual(buckets.at(-1), { start: end, end: now, count: 1 });
      const rolling = inspectionActivity(reports, now, 1);
      assert.ok(rolling.buckets.every(bucket => bucket.end - bucket.start === 2 * hour));
    }
  } finally {
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
});

test("empty series keep zero counts, and integer tick marks cover the largest bucket", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  for (const days of [1, 7, 30, 90] satisfies ActivityPeriod[]) {
    const empty = inspectionActivity([], now, days);
    assert.equal(empty.total, 0);
    assert.ok(empty.buckets.every(bucket => bucket.count === 0));
    assert.deepEqual(empty.ticks, [0, 1]);
  }
  for (const [peak, step, top] of [[1, 1, 1], [5, 2, 6], [21, 10, 30], [12483, 5000, 15000]]) {
    const { total, ticks } = inspectionActivity(Array(peak).fill(reportAt(now)), now, 7);
    assert.equal(total, peak);
    assert.deepEqual(ticks, Array.from({ length: top / step + 1 }, (_, i) => i * step));
  }
});
