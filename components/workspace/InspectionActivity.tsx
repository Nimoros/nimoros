"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { inspectionActivity, type ActivityPeriod } from "@/lib/inspection-activity";
import type { Report } from "@/lib/model";
import styles from "./inspection-activity.module.css";

const periods = [
  { days: 1, label: "24h", grouping: "2-hour totals" },
  { days: 7, label: "7d", grouping: "Daily totals" },
  { days: 30, label: "30d", grouping: "3-day totals" },
  { days: 90, label: "90d", grouping: "6-day totals" },
] as const;
const date = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
const fullDate = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" });
const hour = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dateTime = new Intl.DateTimeFormat("en-GB", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const number = new Intl.NumberFormat("en");
const compactNumber = new Intl.NumberFormat("en", { notation: "compact" });
type Activity = ReturnType<typeof inspectionActivity>;

function ActivityPlot({ activity, hourly, grouping }: { activity: Activity; hourly: boolean; grouping: string }) {
  const { buckets, ticks, total } = activity;
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const columns = useRef<HTMLDivElement>(null);
  const last = buckets.length - 1;
  const selectedIndex = selected ?? Math.max(0, buckets.findLastIndex(bucket => bucket.count > 0));
  const active = hovered ?? selectedIndex;
  const max = ticks[ticks.length - 1];

  function intervalLabel(index: number) {
    const { start, end } = buckets[index];
    if (hourly) return dateTime.formatRange(start, end);
    return date.formatRange(start, index === last ? end : end - 1);
  }

  function inspectWithKeyboard(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const targets: Record<string, number> = { ArrowLeft: Math.max(0, index - 1), ArrowRight: Math.min(last, index + 1), Home: 0, End: last };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setHovered(null);
    columns.current?.querySelectorAll("button")[next]?.focus();
  }

  return <figure className={styles.figure} aria-label={`Saved inspections, ${grouping.toLowerCase()}`}>
    <div className={styles.plot}>
      <div className={styles.scale} aria-hidden="true">
        {ticks.map(tick => <div key={tick} className={styles.tick} style={{ bottom: `${tick / max * 100}%` }}>
          <span>{compactNumber.format(tick)}</span>
        </div>)}
      </div>
      {total > 0 ? <div className={styles.columns} ref={columns} role="group" aria-label="Inspections by interval" onPointerLeave={() => setHovered(null)}>
        {buckets.map(({ count }, index) => <button
          key={index} type="button" className={styles.column} data-active={index === active}
          tabIndex={index === selectedIndex ? 0 : -1}
          aria-label={`${intervalLabel(index)}, ${number.format(count)} ${count === 1 ? "inspection" : "inspections"}`}
          onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(index); }}
          onFocus={() => { setHovered(null); setSelected(index); }}
          onClick={() => setSelected(index)} onKeyDown={event => inspectWithKeyboard(event, index)}
        >
          {count > 0 && <span className={styles.bar} style={{ height: `${count / max * 100}%` }} aria-hidden="true">
            <span className={styles.value}>{compactNumber.format(count)}</span>
          </span>}
        </button>)}
      </div> : <p className={styles.empty}>No inspections in this period</p>}
    </div>
    <div className={styles.dates} aria-hidden="true">
      {buckets.map(({ start }, index) => <span key={index}
        data-medium={index % 2 === 0 && index < last - 1 || index === last}
        data-narrow={[0, Math.round(last / 3), Math.round(2 * last / 3), last].includes(index)}>
        <span>{hourly ? hour.format(start) : date.format(start)}</span>
      </span>)}
    </div>
    <figcaption className={styles.caption}>
      <span className={styles.legend}>{grouping}</span>
      {total > 0 && <span className={styles.detail}>
        {intervalLabel(active)}<span aria-hidden="true">·</span><strong>{number.format(buckets[active].count)} {buckets[active].count === 1 ? "inspection" : "inspections"}</strong>
      </span>}
    </figcaption>
  </figure>;
}

export default function InspectionActivity({ reports }: { reports: Report[] }) {
  const [days, setDays] = useState<ActivityPeriod>(7);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, []);
  const activity = inspectionActivity(reports, now, days);
  const period = periods.find(period => period.days === days)!;

  return <section className={styles.card} aria-labelledby="inspection-activity-title">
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
    <p className={styles.total}><strong>{number.format(activity.total)}</strong> saved {activity.total === 1 ? "inspection" : "inspections"}</p>
    <ActivityPlot key={days} activity={activity} hourly={days === 1} grouping={period.grouping} />
  </section>;
}
