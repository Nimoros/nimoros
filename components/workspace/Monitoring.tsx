"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Report } from "@/lib/model";
import type { MonitorAlert, MonitoringState, Watch, WatchChannel } from "@/lib/monitoring";
import { useWorkspace } from "@/lib/use-review";
import { PageHead, Pager } from "./WorkspaceUI";
import s from "./monitoring.module.css";

const channels: Record<WatchChannel, string> = { branch: "Branch", tag: "Tag", release: "Latest stable release" };
const alertActions = { read: "Mark read", acknowledge: "Acknowledge", resolve: "Resolve", snooze: "Snooze for one day" };
type Mutation = (data: { action: string; [key: string]: unknown }) => Promise<void>;

async function request(body?: object, signal?: AbortSignal): Promise<MonitoringState> {
  const response = await fetch("/api/monitoring", { cache: "no-store", signal, method: body ? "POST" : "GET",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not load monitoring.");
  return result;
}

function Time({ value }: { value: string | null }) {
  return value ? <time dateTime={value}>{new Date(value).toLocaleString()}</time> : <>Pending first check</>;
}

function WatchOptions({ report, mutate }: { report: Report; mutate: Mutation }) {
  const { workspace } = useWorkspace();
  const project = workspace.projects.find(item => item.id === report.projectId);
  const requested = report.requestedRef || project?.ref || "";
  const pinned = /^[0-9a-f]{7,40}$/i.test(requested);
  const [channel, setChannel] = useState<WatchChannel>("branch");
  const [ref, setRef] = useState(pinned ? project?.ref || "" : requested);
  const versions = workspace.policyHistory[report.projectId]?.map(item => item.policy) ?? [];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void mutate({ action: "watch", reportId: report.id, channel, ref: channel === "release" ? "" : ref.trim(),
      cadenceMinutes: Number(data.get("cadence")), policyVersion: Number(data.get("policy")) });
  }
  return <form onSubmit={submit}>
    <p>{report.source}{report.scope && " · " + report.scope} · Reviewed commit <code>{report.revision?.slice(0, 12)}</code></p>
    {pinned && <p>This report is pinned to a commit. Select a moving branch, tag, or release to track updates.</p>}
    <div className={s.fields}><label className="ws-field">Track<select value={channel} onChange={e => setChannel(e.target.value as WatchChannel)}>
      {Object.entries(channels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    {channel !== "release" && <label className="ws-field">Reference<input value={ref} required maxLength={255} onChange={e => setRef(e.target.value)} /></label>}
    <label className="ws-field">Check every<select defaultValue="60" name="cadence"><option value="5">5 minutes</option><option value="60">Hour</option>
      <option value="1440">Day</option><option value="10080">Week</option></select></label>
    <label className="ws-field">Policy version<select name="policy" defaultValue={report.policy?.version}>
      {(versions.length ? versions : report.policy ? [report.policy] : []).map(policy => <option key={policy.version} value={policy.version}>{policy.name} · v{policy.version}</option>)}
    </select></label></div>
    <button className="ws-button ws-primary" type="submit">Watch skill</button>
  </form>;
}

function WatchForm({ mutate }: { mutate: Mutation }) {
  const { workspace } = useWorkspace();
  const requested = useSearchParams().get("report");
  const eligible = workspace.reports.filter(report => report.provenance === "repository" && report.execution === "completed" &&
    report.revision && report.policy && (workspace.decisions[report.id]?.action === "acknowledged" || workspace.baselines.some(base => base.reportId === report.id)));
  const [selected, select] = useState(requested ?? "");
  const report = eligible.find(item => item.id === selected) ?? eligible[0];
  return <section className={"ws-panel " + s.panel}><h2>Watch a reviewed skill</h2>
    {report ? <><label className="ws-field">Reviewed report<select value={report.id} onChange={e => select(e.target.value)}>
      {eligible.map(item => <option key={item.id} value={item.id}>{item.name} · {item.version}{item.scope && " / " + item.scope}</option>)}
    </select></label><WatchOptions key={report.id} report={report} mutate={mutate} /></> :
    <p>Accept a completed GitHub report or select it as the reviewed project baseline to start watching. <Link href="/app/reports">Open reports</Link></p>}
  </section>;
}

function WatchList({ watches, mutate }: { watches: Watch[]; mutate: Mutation }) {
  return <section className={"ws-panel " + s.panel}><h2>Watched skills</h2>
    {!watches.length && <p>No skills watched yet.</p>}
    {watches.map(watch => <article key={watch.id} className={s.row}>
      <h3>{watch.repository.replace("https://github.com/", "")}{watch.scope && " / " + watch.scope}</h3>
      <p>{channels[watch.channel]} {watch.ref} · Every {watch.cadenceMinutes} minutes · Policy v{watch.policyVersion}</p>
      <dl><div><dt>State</dt><dd>{watch.paused ? "Paused" : watch.checking ? "Checking" : "Scheduled"}</dd></div>
        <div><dt>Last successful check</dt><dd><Time value={watch.lastSuccessAt} /></dd></div>
        {!watch.paused && <div><dt>Next check</dt><dd><Time value={watch.nextCheckAt} /></dd></div>}</dl>
      {watch.error && <p role="status">Last check failed. {watch.error}</p>}
      <div className={s.links}><Link href={"/app/reports/" + encodeURIComponent(watch.baselineId)}>Reviewed baseline</Link>
        {watch.lastSuccessAt && <Link href={"/app/reports/" + encodeURIComponent(watch.lastReportId)}>Last inspected snapshot</Link>}
        {watch.jobId && <Link href={"/app/inspect?job=" + encodeURIComponent(watch.jobId)}>Inspection progress</Link>}</div>
      <div className={s.actions}><button className="ws-button" type="button" onClick={() => void mutate({ action: watch.paused ? "resume" : "pause", id: watch.id })}>{watch.paused ? "Resume" : "Pause"}</button>
        {!watch.paused && <button className="ws-button" type="button" onClick={() => void mutate({ action: "recheck", id: watch.id })}>Check now</button>}</div>
    </article>)}
  </section>;
}

function Alerts({ alerts, mutate }: { alerts: MonitorAlert[]; mutate: Mutation }) {
  const { workspace } = useWorkspace();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const size = workspace.settings.pageSize;
  const rows = alerts.filter(item => !status || item.status === status);
  const current = Math.max(0, Math.min(page, Math.ceil(rows.length / size) - 1));
  return <section className={"ws-panel " + s.panel}><label className="ws-field">Status<select value={status} onChange={e => { setStatus(e.target.value); setPage(0); }}>
    <option value="">All alerts</option>{["unread", "read", "acknowledged", "resolved", "snoozed"].map(item => <option key={item} value={item}>{item}</option>)}</select></label>
    {!rows.length && <p>{alerts.length ? "No alerts match this status." : "No alerts recorded yet."}</p>}
    {rows.slice(current * size, (current + 1) * size).map(item => <article key={item.id} className={s.row}>
      <h2>{item.title}</h2><p>{item.change} · {item.status} · <Time value={item.createdAt} /></p>
      {item.snoozedUntil && item.status === "snoozed" && <p>Snoozed until <Time value={item.snoozedUntil} /></p>}
      <div className={s.links}>{item.reportId && <Link href={item.findingId ? "/app/reports/" + encodeURIComponent(item.reportId) +
        "?tab=evidence&finding=" + encodeURIComponent(item.findingId) : item.baselineId ?
        "/app/compare/" + encodeURIComponent(item.reportId) + "?before=" + encodeURIComponent(item.baselineId) :
        "/app/reports/" + encodeURIComponent(item.reportId)}>Review evidence</Link>}
        {item.change === "installed" && <Link href="/app/installed">Inspect device observation</Link>}</div>
      {item.status !== "resolved" && <div className={s.actions}>{Object.entries(alertActions)
        .filter(([action]) => (action !== "read" || item.status === "unread") && (action !== "acknowledge" || item.status !== "acknowledged"))
        .map(([action, label]) => <button key={action} type="button" className="ws-button" onClick={() => void mutate({ action, id: item.id })}>{label}</button>)}</div>}
    </article>)}
    <Pager page={current} pageSize={size} total={rows.length} onPage={setPage} />
  </section>;
}

export default function Monitoring({ view }: { view: "monitoring" | "alerts" }) {
  const [state, setState] = useState<MonitoringState>();
  const [revision, refresh] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const sequence = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const current = ++sequence.current;
    request(undefined, controller.signal).then(data => { if (current === sequence.current) setState(data); })
      .catch((cause: Error) => { if (!controller.signal.aborted && current === sequence.current) setError(cause.message); });
    return () => controller.abort();
  }, [revision]);
  async function mutate(data: { action: string; [key: string]: unknown }) {
    if (locked.current) return;
    sequence.current++;
    locked.current = true; setBusy(true); setError(""); setNotice("");
    try { setState(await request(data)); setNotice(data.action === "recheck" ? "Check queued for the next scheduler run." : "Workspace updated."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this change."); }
    finally { locked.current = false; setBusy(false); }
  }
  return <><PageHead title={view === "monitoring" ? "Monitoring" : "Alerts"} description={view === "monitoring" ?
    "Compare upstream revisions against the repository snapshot you reviewed." : "Review access changes and follow the evidence to the affected skill."}
    action={<div className={s.actions}><button type="button" className="ws-button" disabled={busy} onClick={() => { setError(""); refresh(n => n + 1); }}>Refresh</button>
      <Link className="ws-button" href={view === "monitoring" ? "/app/alerts" : "/app/monitoring"}>{view === "monitoring" ? "View alerts" : "Watched skills"}</Link></div>} />
    {error && <p role="alert" className="ws-notice is-error">{error} <button className="ws-button" onClick={() => { setError(""); refresh(n => n + 1); }}>Retry</button></p>}
    {notice && <p role="status" className="ws-notice">{notice}</p>}
    {!state && !error && <p role="status">Loading monitoring data…</p>}
    {state && <fieldset disabled={busy} className={s.stack} aria-label={view} aria-busy={busy}>
      {view === "monitoring" ? <><WatchForm mutate={mutate} /><WatchList watches={state.watches} mutate={mutate} /></> : <Alerts alerts={state.alerts} mutate={mutate} />}
    </fieldset>}
  </>;
}

export function WatchReportLink({ report }: { report: Report }) {
  const { workspace } = useWorkspace();
  const eligible = report.provenance === "repository" && report.execution === "completed" && report.revision && report.policy &&
    (workspace.decisions[report.id]?.action === "acknowledged" || workspace.baselines.some(item => item.reportId === report.id));
  return eligible ? <Link className="ws-button" href={"/app/monitoring?report=" + encodeURIComponent(report.id)}>Watch skill</Link> : null;
}

export function UpstreamStatus({ report }: { report: Report }) {
  const [watches, setWatches] = useState<Watch[]>([]);
  useEffect(() => {
    if (report.provenance !== "repository") return;
    const controller = new AbortController();
    request(undefined, controller.signal).then(data => setWatches(data.watches.filter(watch =>
      watch.projectId === report.projectId && watch.scope === (report.scope ?? "") &&
      (watch.baselineId === report.id || watch.lastReportId === report.id)))).catch(() => {});
    return () => controller.abort();
  }, [report]);
  if (!watches.length) return <><strong>Unknown</strong><small>Snapshot recorded <Time value={report.createdAt} /></small></>;
  return <>{watches.map(watch => <small key={watch.id}><strong>{!watch.lastSuccessAt || watch.error ? "Unknown" :
    watch.lastRevision === report.revision ? "Current" : "Update available"}</strong> · {watch.ref || channels[watch.channel]} · <Time value={watch.lastSuccessAt} /></small>)}</>;
}
