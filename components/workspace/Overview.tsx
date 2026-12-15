"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Bell, Boxes, ChevronDown, ChevronRight, CircleCheck, ClipboardList, Clock3, Files, GitCompareArrows, Radio, ShieldAlert, TriangleAlert } from "lucide-react";
import { dashboardSummary, monitoringSummary, priorityQueue, type PriorityItem } from "@/lib/dashboard";
import { reviewState } from "@/lib/store";
import { useMonitoringSnapshot } from "@/lib/use-monitoring";
import { useWorkspace } from "@/lib/use-review";
import { ActivityRows } from "./WorkspaceSettings";
import { formatDate, PanelTitle } from "./WorkspaceUI";
import FirstInspection from "./FirstInspection";
import InspectionActivity from "./InspectionActivity";
import RecentSkills from "./RecentSkills";
import SecurityInsights from "./SecurityInsights";
import "./overview.css";

type Summary = ReturnType<typeof dashboardSummary>;
type Monitoring = ReturnType<typeof monitoringSummary>;
const queueLabels = {
  all: "Top priorities", pending: "Pending reviews", violations: "Policy violations",
  access: "Access changes", monitoring: "Monitoring alerts",
};
type Filter = keyof typeof queueLabels;
const number = new Intl.NumberFormat("en");

function Metrics({ summary, monitor, error, choose }: {
  summary: Summary; monitor: Monitoring | null; error: string; choose: (filter: Filter) => void;
}) {
  const { newest, addedSkills, violations, pending, high, violationTrend } = summary;
  const metrics = [
    {
      label: "Total skills", icon: Boxes, value: newest.length, tone: "purple",
      info: "One skill per inspected source and directory. The trend counts scopes first seen in the last seven days.",
      note: newest.length ? "+" + addedSkills + " in 7 days" : "Awaiting first scan",
      href: newest.length ? "#recent-skills" : "#start-inspection",
    },
    {
      label: "Policy violations", icon: ShieldAlert, value: violations.length, tone: "red",
      info: "All violations in the latest report per skill, including reviewed findings. The comparison uses saved reports from seven days ago.",
      note: violationTrend === null ? "Latest reports" : violationTrend === 0 ? "No change in 7 days" :
        (violationTrend > 0 ? "+" : "−") + Math.abs(violationTrend) + " in 7 days",
      filter: "violations",
    },
    {
      label: "Pending reviews", icon: ClipboardList, value: pending.length, tone: "amber",
      info: "Violations and review findings still awaiting a decision, including expired suppressions.",
      note: number.format(high) + " high severity", filter: "pending",
    },
    {
      label: "Monitored projects", icon: Radio, value: monitor?.projects, tone: "teal",
      info: "Distinct projects with at least one active watch. Paused watches are excluded.",
      note: monitor ? number.format(monitor.watches) + (monitor.watches === 1 ? " active watch" : " active watches") :
        error ? "Unavailable" : "Loading…",
      href: "/app/monitoring",
    },
  ] as const;
  return <nav className="ws-metrics" aria-label="Security overview">
    {metrics.map(metric => <Link key={metric.label} className="ws-panel ws-metric" data-tone={metric.tone}
      href={"href" in metric ? metric.href : newest.length ? "#review-queue" : "#start-inspection"}
      onClick={"filter" in metric ? () => choose(metric.filter) : undefined} title={metric.info}>
      <span className="ws-metric-heading"><span><metric.icon size={18} aria-hidden="true" /></span>{metric.label}
        <ArrowUpRight size={15} aria-hidden="true" /></span>
      <span className="ws-metric-value">
        <strong key={metric.value}>{metric.value === undefined ? "—" : number.format(metric.value)}</strong>
        <small>{metric.note}</small>
      </span>
    </Link>)}
  </nav>;
}

function PriorityRow({ item }: { item: PriorityItem }) {
  const Icon = item.reviewed ? CircleCheck : item.source === "monitoring" ? Bell :
    item.source === "change" ? GitCompareArrows : item.level === "high" ? ShieldAlert : TriangleAlert;
  const tone = item.reviewed ? "neutral" : item.level === "high" ? "danger" : item.level === "medium" ? "review" : "neutral";
  return <Link className="ws-queue-link" href={item.href}>
    <span className={"ws-queue-icon is-" + tone}><Icon size={17} aria-hidden="true" /></span>
    <span className="ws-queue-detail"><strong>{item.title}</strong>
      <small>{item.detail} · {item.label}</small></span>
    <span className={"ws-status ws-priority-level is-" + tone}>
      {item.level ?? (item.source === "monitoring" ? "Alert" : "Change")}
    </span>
    <ChevronRight size={15} aria-hidden="true" />
  </Link>;
}

function PriorityAlerts({ summary, monitor, filter, choose }: {
  summary: Summary; monitor: Monitoring | null; filter: Filter; choose: (filter: Filter) => void;
}) {
  const [expanded, expand] = useState(false);
  const alerts = monitor?.alerts ?? [];
  const groups = { all: priorityQueue(summary, alerts), ...summary, monitoring: alerts };
  const items = groups[filter];
  return <section className="ws-panel ws-priority" id="review-queue" aria-labelledby="priority-title">
    <header className="ws-panel-title">
      <h2 id="priority-title">Priority alerts</h2>
      <label className="ws-priority-select">
        <select value={filter} aria-label="Filter priority alerts" onChange={event => { choose(event.target.value as Filter); expand(false); }}>
          {(Object.keys(queueLabels) as Filter[]).map(key =>
            <option key={key} value={key} disabled={key === "monitoring" && !monitor}>{queueLabels[key]}
              {key === "monitoring" && !monitor ? " (—)" : " (" + number.format(groups[key].length) + ")"}</option>)}
        </select>
        <ChevronDown size={15} aria-hidden="true" />
      </label>
    </header>
    {items.length > 0 ? <div className="ws-priority-items" key={filter}>
      {(expanded ? items : items.slice(0, 4)).map(item => <PriorityRow key={item.key} item={item} />)}
    </div> : <div className="ws-empty">
      <CircleCheck size={24} aria-hidden="true" />
      <p role="status">{filter === "access" ? "No pending access changes against reviewed baselines." :
        filter === "all" ? "No pending findings or access changes in the latest reports." :
        filter === "monitoring" && !monitor ? "Monitoring data unavailable." : "No " + queueLabels[filter].toLowerCase() + " to show."}</p>
    </div>}
    <footer>
      {items.length > 4 && <button type="button" className="ws-inline-button ws-queue-more" aria-expanded={expanded}
        onClick={() => expand(!expanded)}>{expanded ? "Show fewer" : "Show all " + number.format(items.length)}<ChevronDown size={14} /></button>}
      <Link className="ws-text-link" href="/app/alerts">All monitoring alerts <ArrowUpRight size={14} /></Link>
    </footer>
  </section>;
}

export default function Overview() {
  const { workspace } = useWorkspace();
  const { data, error, refresh } = useMonitoringSnapshot();
  const [filter, choose] = useState<Filter>("all");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const update = () => setNow(Date.now());
    // Include scans completed after the last clock tick in the current chart.
    const unsubscribe = reviewState.subscribe(update);
    const timer = window.setInterval(update, 60_000);
    window.addEventListener("focus", update);
    return () => { unsubscribe(); window.clearInterval(timer); window.removeEventListener("focus", update); };
  }, []);
  const summary = useMemo(() => dashboardSummary(workspace, now), [workspace, now]);
  const { reports, newest, activity } = summary;
  const monitor = useMemo(() => data && monitoringSummary(data, reports), [data, reports]);
  const priorities = <PriorityAlerts summary={summary} monitor={monitor} filter={filter} choose={choose} />;
  const history = activity.length > 0 && <section className="ws-panel">
    <PanelTitle title="Workspace activity" href="/app/activity" action="All activity" />
    <ActivityRows activity={activity} />
  </section>;

  return <div className="ws-overview">
    <header className="ws-overview-banner">
      <h1>Workspace overview</h1>
      {reports.length ? <div className="ws-overview-meta">
        <span><Clock3 size={15} aria-hidden="true" />Last scan <time dateTime={reports[0].createdAt}>{formatDate(reports[0].createdAt)}</time></span>
        <Link href="/app/reports"><Files size={15} aria-hidden="true" />{number.format(reports.length)} saved {reports.length === 1 ? "report" : "reports"}<ArrowUpRight size={14} /></Link>
      </div> : <p>Inspect a skill to see which files, credentials, and services it can access.</p>}
    </header>
    <Metrics summary={summary} monitor={monitor} error={error} choose={choose} />
    {error && <p className="ws-notice is-error" role="alert">Monitoring data unavailable. <button className="ws-inline-button" onClick={refresh}>Retry</button></p>}
    {reports.length ? <>
      <div className="ws-overview-grid">{priorities}<InspectionActivity reports={reports} now={now} /></div>
      <RecentSkills reports={newest} />
      <div className={history ? "ws-overview-grid" : undefined}>
        <SecurityInsights key={[summary.insight.selected.id, summary.insight.baseline?.id, !!summary.insight.credentialCount].join(":")} insight={summary.insight} />
        {history}
      </div>
    </> : <>
      {!!monitor?.alerts.length && priorities}
      <FirstInspection />
      {history}
    </>}
  </div>;
}
