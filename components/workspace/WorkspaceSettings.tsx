"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, History, Search } from "lucide-react";
import { reviewService, type ActivityKind, type WorkspaceActivity, type WorkspaceSettings as Preferences } from "@/lib/review";
import { useWorkspace } from "@/lib/use-review";
import { defaultSettings } from "@/lib/workspace";
import { formatDate, Pager, PageHead, projectHref } from "./WorkspaceUI";
import { WorkspaceAccount } from "./WorkspaceAccount";
import { DeveloperKeys } from "./DeveloperKeys";
import { DataControls } from "./DataControls";
import styles from "./preferences.module.css";

export const activityLabels: Record<ActivityKind, string> = {
  "inspection-started": "Inspection submitted", "inspection-failed": "Inspection failed", "inspection-cancelled": "Inspection cancelled",
  "report-recorded": "Inspection completed", "report-imported": "Report imported", "policy-saved": "Policy version saved",
  "decision-saved": "Review decision saved", "project-created": "Project created", "project-updated": "Project updated",
  "archive-migrated": "Historical data recovered", "report-exported": "Report exported", "comparison-saved": "Comparison saved",
  "baseline-selected": "Access baseline selected", "baseline-removed": "Access baseline removed",
};

export function ActivityRows({ activity }: { activity: WorkspaceActivity[] }) {
  return <div className="ws-activity">
    {activity.map(item => {
      const detail = item.kind === "inspection-started" ? item.ref || "Default branch" : item.detail;
      const link = item.reportId ? "/app/reports/" + encodeURIComponent(item.reportId) :
        item.projectId ? projectHref(item.projectId) : item.repository ? "/app/inspect?" + new URLSearchParams({ repository: item.repository, ref: item.ref ?? "" }) : null;
      const text = <><span className="ws-timeline-mark"><History size={13} aria-hidden="true"/></span>
        <span className={styles.event}>
          <span className={styles.eventHeader}><strong>{activityLabels[item.kind]}</strong><time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time></span>
          <span className={styles.eventItem}>{item.label}</span>
          {detail && <small>{detail}</small>}
        </span></>;
      return link ? <Link href={link} key={item.id}>{text}</Link> : <div className="ws-activity-static" key={item.id}>{text}</div>;
    })}
  </div>;
}

export function ActivityPage() {
  const { workspace } = useWorkspace();
  const [kind, setKind] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const rows = workspace.activity.filter(item => (!kind || item.kind === kind) &&
    [item.label, item.detail, activityLabels[item.kind]].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  const pageSize = workspace.settings.pageSize;
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  return <>
    <PageHead title="Activity" description="Review workspace inspections, policy revisions, exports, and decisions."/>
    <section className="ws-panel">
      <div className="ws-toolbar"><label className="ws-search"><Search size={16} aria-hidden="true"/><input aria-label="Search activity" placeholder="Search activity…" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }}/></label>
        <label className="ws-filter"><select aria-label="Activity type" value={kind} onChange={event => { setKind(event.target.value); setPage(0); }}>
          <option value="">All activity</option>{Object.entries(activityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label></div>
      {rows.length > 0 && <><ActivityRows activity={rows.slice(current * pageSize, (current + 1) * pageSize)}/>
        <Pager total={rows.length} page={current} pageSize={pageSize} onPage={setPage}/></>}
      {!rows.length && (workspace.activity.length ? <div className="ws-empty"><Search size={25} aria-hidden="true"/><h2>No matching activity</h2>
        <p>Try another search or activity type.</p><button className="ws-button" type="button" onClick={() => { setSearch(""); setKind(""); setPage(0); }}>Clear filters</button></div>
        : <div className="ws-empty"><History size={25} aria-hidden="true"/><h2>No activity yet</h2>
          <p>Your inspection and review history will appear here.</p><Link className="ws-button" href="/app/inspect">Start an inspection<ArrowRight size={15} aria-hidden="true"/></Link></div>)}
    </section>
  </>;
}

export function SettingsPage() {
  const { workspace } = useWorkspace();
  const [draft, setDraft] = useState<Preferences | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const value = draft ?? workspace.settings;
  const dirty = JSON.stringify(value) !== JSON.stringify(workspace.settings);
  function change<T extends keyof Preferences>(key: T, next: Preferences[T]) {
    setDraft({ ...value, [key]: next }); setNotice("");
  }
  return <>
    <PageHead title="Settings" description="Set your workspace appearance, table layout, and report export format."/>
    <div className={styles.column}>
      <WorkspaceAccount />
      <form className={`ws-panel ${styles.preferences}`} aria-busy={saving} onSubmit={async event => {
        event.preventDefault(); setSaving(true); setNotice("");
        try { await reviewService.saveSettings(value); setDraft(null); setNotice("Preferences saved."); }
        catch (error) { setNotice(error instanceof Error ? error.message : "Could not save preferences."); }
        finally { setSaving(false); }
      }}>
        <fieldset className={styles.group} disabled={saving}>
          <legend>Appearance</legend>
          <label className="ws-field">Theme<select value={value.theme} onChange={event => change("theme", event.target.value as Preferences["theme"])}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
          <label className="ws-field">Motion<select value={value.motion} onChange={event => change("motion", event.target.value as Preferences["motion"])}><option value="system">System</option><option value="reduced">Reduce motion</option></select></label>
        </fieldset>
        <fieldset className={styles.group} disabled={saving}>
          <legend>Tables and reports</legend>
          <label className="ws-field">Table density<select value={value.density} onChange={event => change("density", event.target.value as Preferences["density"])}><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></label>
          <label className="ws-field">Results per page<select value={value.pageSize} onChange={event => change("pageSize", Number(event.target.value) as Preferences["pageSize"])}><option>10</option><option>20</option><option>50</option></select></label>
          <label className="ws-field">Default export format<select value={value.exportFormat} onChange={event => change("exportFormat", event.target.value as Preferences["exportFormat"])}><option value="json">JSON</option><option value="markdown">Markdown</option></select></label>
        </fieldset>
        <div className={styles.actions}><button className="ws-button ws-primary" type="submit" disabled={!dirty || saving}>{saving ? "Saving…" : "Save preferences"}</button>
          <button className="ws-button" type="button" disabled={saving} onClick={() => { setDraft(defaultSettings); setNotice(""); }}>Restore defaults</button>
          <span role="status">{notice || (dirty ? "Unsaved changes" : "")}</span>
        </div>
      </form>
      <DataControls reports={workspace.reports} />
      <DeveloperKeys />
      <section className={styles.viewer}><h2>Local report viewer</h2>
        <p>Open a JSON report in this tab. Save it from the viewer to keep it in your workspace history.</p>
        <Link className="ws-text-link" href="/app/inspect?mode=local">Open a report<ArrowRight size={15} aria-hidden="true"/></Link>
      </section>
    </div>
  </>;
}
