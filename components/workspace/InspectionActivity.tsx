"use client";

import { ChevronDown, Info } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { activityPoints, inspectionActivity, type ActivityMetric, type ActivityPeriod } from "@/lib/inspection-activity";
import type { Report } from "@/lib/model";
import styles from "./inspection-activity.module.css";

const periods = [
  { days: 1, label: "24h", grouping: "2-hour totals" },
  { days: 7, label: "7d", grouping: "Daily totals" },
  { days: 30, label: "30d", grouping: "3-day totals" },
  { days: 90, label: "90d", grouping: "6-day totals" },
] as const;
const metrics = {
  inspections: { label: "Inspections", unit: "inspection", detail: "Completed scans by inspection date." },
  violations: { label: "Policy violations", unit: "violation", detail: "Violations per scan, including repeat detections." },
  credentials: { label: "Credential findings", unit: "finding", detail: "Credential uses flagged for review or marked as violations in each scan." },
  resolved: { label: "Resolved findings", unit: "finding", detail: "Findings that a full rescan of the same files no longer flags under the same checks and policy. This does not confirm a fix." },
} satisfies Record<ActivityMetric, { label: string; unit: string; detail: string }>;
const date = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
const fullDate = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" });
const hour = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dateTime = new Intl.DateTimeFormat("en-GB", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const number = new Intl.NumberFormat("en");
const compactNumber = new Intl.NumberFormat("en", { notation: "compact" });
type Activity = ReturnType<typeof inspectionActivity>;

function ActivityPlot({ activity, metric, hourly, grouping }: { activity: Activity; metric: ActivityMetric; hourly: boolean; grouping: string }) {
  const { buckets, ticks, total, observations } = activity;
  const { label, unit, detail } = metrics[metric];
  const [selected, setSelected] = useState<number | null>(null);
  const [tooltip, setTooltip] = useState<number | null>(null);
  const columns = useRef<HTMLDivElement>(null);
  const last = buckets.length - 1;
  const selectedIndex = selected ?? Math.max(0, buckets.findLastIndex(bucket => bucket.count > 0));
  const active = tooltip ?? selectedIndex;
  const position = (active + .5) / buckets.length * 100;
  const max = ticks[ticks.length - 1];
  const empty = !observations && metric === "resolved" ? "No comparable rescans in this period" :
    !observations ? "No inspections in this period" : `No ${label.toLowerCase()} in this period`;

  function valueLabel(count: number) {
    return `${number.format(count)} ${unit}${count === 1 ? "" : "s"}`;
  }

  function intervalLabel(index: number) {
    const { start, end } = buckets[index];
    if (hourly) return dateTime.formatRange(start, end);
    return date.formatRange(start, index === last ? end : end - 1);
  }

  function inspectWithKeyboard(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "Escape") { setTooltip(null); return; }
    const targets: Record<string, number> = { ArrowLeft: Math.max(0, index - 1), ArrowRight: Math.min(last, index + 1), Home: 0, End: last };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    columns.current?.querySelectorAll("button")[next]?.focus();
  }

  return <figure className={styles.figure} aria-label={`${label}, ${grouping.toLowerCase()}`}>
    <div className={styles.plot}>
      <div className={styles.scale} aria-hidden="true">
        {ticks.map(tick => <div key={tick} className={styles.tick} style={{ bottom: `${tick / max * 100}%` }}>
          <span>{compactNumber.format(tick)}</span>
        </div>)}
      </div>
      {total > 0 ? <div className={styles.columns} ref={columns} role="group" aria-label={`${label} by interval`}
        onPointerLeave={event => { if (event.pointerType === "mouse") setTooltip(null); }}
        onBlur={() => setTooltip(null)}>
        {buckets.map(({ count }, index) => <button
          key={index} type="button" className={styles.column} data-active={index === active}
          tabIndex={index === selectedIndex ? 0 : -1}
          aria-label={`${intervalLabel(index)}, ${valueLabel(count)}`}
          onPointerEnter={event => { if (event.pointerType === "mouse") setTooltip(index); }}
          onFocus={() => { setTooltip(index); setSelected(index); }}
          onClick={() => { setSelected(index); setTooltip(index); }} onKeyDown={event => inspectWithKeyboard(event, index)}
        >
          {count > 0 && <span className={styles.bar} style={{ height: `${count / max * 100}%` }} aria-hidden="true">
            <span className={styles.value}>{compactNumber.format(count)}</span>
          </span>}
        </button>)}
        {tooltip !== null && <span className={styles.tooltip} aria-hidden="true" style={{ left: `${position}%`, transform: `translateX(-${position}%)` }}>
          {intervalLabel(active)} <strong>{valueLabel(buckets[active].count)}</strong>
        </span>}
      </div> : <p className={styles.empty}>{empty}</p>}
    </div>
    <div className={styles.dates} aria-hidden="true">
      {buckets.map(({ start }, index) => <span key={index}
        data-medium={index % 2 === 0 && index < last - 1 || index === last}
        data-narrow={[0, Math.round(last / 3), Math.round(2 * last / 3), last].includes(index)}>
        <span>{hourly ? hour.format(start) : date.format(start)}</span>
      </span>)}
    </div>
    <figcaption className={styles.caption}><Info size={14} aria-hidden="true" /><span>{grouping} · {detail}</span></figcaption>
  </figure>;
}

export default function InspectionActivity({ reports, now }: { reports: Report[]; now: number }) {
  const [days, setDays] = useState<ActivityPeriod>(7);
  const [metric, setMetric] = useState<ActivityMetric>("inspections");
  const points = useMemo(() => activityPoints(reports, metric), [reports, metric]);
  const activity = inspectionActivity(points, now, days);
  const period = periods.find(period => period.days === days)!;

  return <section className={styles.card} data-metric={metric} aria-labelledby="inspection-activity-title">
    <header className={styles.header}>
      <div>
        <h2 id="inspection-activity-title">Inspection activity</h2>
        <p>{fullDate.formatRange(activity.buckets[0].start, now)}</p>
      </div>
      <div className={styles.periods} role="group" aria-label="Activity period">
        {periods.map(period => <button key={period.days} type="button" aria-pressed={period.days === days}
          onClick={() => setDays(period.days)}>{period.label}</button>)}
      </div>
    </header>
    <div className={styles.summary}>
      <div className={styles.total} aria-live="polite" aria-atomic="true">
        <strong>{metric !== "inspections" && !activity.observations ? "—" : number.format(activity.total)}</strong>
        <span className="ws-sr">{metrics[metric].label}</span>
        <span>{days === 1 ? "in 24 hours" : `in ${days} days`}</span>
      </div>
      <label className={styles.metric}>
        <select value={metric} aria-label="Activity metric" onChange={event => setMetric(event.target.value as ActivityMetric)}>
          {Object.entries(metrics).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
        </select>
        <ChevronDown size={14} aria-hidden="true" />
      </label>
    </div>
    <ActivityPlot key={metric + days} activity={activity} metric={metric} hourly={days === 1} grouping={period.grouping} />
  </section>;
}
