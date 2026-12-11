"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { ArrowRight, BookmarkCheck, CircleAlert } from "lucide-react";
import { baselineForReport, latestBaselineComparisons } from "@/lib/baseline-changes";
import { reviewService, type Report } from "@/lib/review";
import { useWorkspace } from "@/lib/use-review";
import { isDemoReport } from "@/lib/workspace";
import { formatDate, reportHref, versionLabel } from "./WorkspaceUI";

function scopeLabel(report: Report) {
  return report.scope || (report.provenance === "repository" ? "Entire repository" : report.source);
}

function snapshotLabel(report: Report) {
  const version = versionLabel(report.version);
  const reference = (report.revision || report.digest)?.slice(0, 8) || report.id.slice(-8);
  return [version, version.includes(reference) ? null : reference, formatDate(report.createdAt)].filter(Boolean).join(" · ");
}

export default function ProjectBaselines({ projectId, reports }: { projectId: string; reports: Report[] }) {
  const { workspace } = useWorkspace();
  const comparisons = useMemo(() => latestBaselineComparisons(workspace, projectId), [workspace, projectId]);
  const eligible = reports.filter(report => report.execution === "completed" && !isDemoReport(report));
  const baselineIds = new Set(workspace.baselines.filter(entry => entry.projectId === projectId).map(entry => entry.reportId));
  const baselines = eligible.filter(report => baselineIds.has(report.id));
  const [choosing, setChoosing] = useState(false);
  const [choice, setChoice] = useState<{ id: string; previous: string | null } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const showPicker = eligible.length > 0 && (choosing || !baselines.length);
  const selected = choice && eligible.find(report => report.id === choice.id);
  const existing = selected && baselineForReport(workspace, selected);
  const stale = Boolean(choice && (existing?.id ?? null) !== choice.previous);

  function choose(id: string) {
    const report = eligible.find(item => item.id === id);
    setChoice(report ? { id, previous: baselineForReport(workspace, report)?.id ?? null } : null);
    setError("");
    setNotice("");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!selected || !choice || pending || stale) return;
    setPending(true);
    setError("");
    try {
      await reviewService.setBaseline(projectId, selected.id, choice.previous);
      setChoosing(false);
      setChoice(null);
      setNotice("Reviewed baseline saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the baseline.");
    } finally {
      setPending(false);
    }
  }

  return <section className="ws-panel ws-project-section ws-baselines" aria-labelledby="ws-baselines-title">
    <div className="ws-panel-title">
      <div><h2 id="ws-baselines-title">Access baseline</h2>
        <p>Compare later inspections with a report you have reviewed for the same source and directory.</p></div>
      {baselines.length > 0 && <button className="ws-button" type="button" aria-expanded={choosing} disabled={pending} onClick={() => {
        setChoosing(!choosing); choose("");
      }}>{choosing ? "Close selection" : "Choose baseline"}</button>}
    </div>
    {baselines.map(baseline => {
      const comparison = comparisons.find(item => item.baseline.id === baseline.id);
      return <div className="ws-baseline-entry" key={baseline.id}>
        <BookmarkCheck size={18} aria-hidden="true" />
        <div><strong>{scopeLabel(baseline)}</strong>
          <Link className="ws-text-link" href={reportHref(baseline) + "?tab=changes"}>Baseline · {snapshotLabel(baseline)}</Link>
          {comparison ? <p>{comparison.changes.length ? `${comparison.changes.length} observed access ${comparison.changes.length === 1 ? "change" : "changes"}` : "No observed access changes"} · {snapshotLabel(comparison.current)}</p>
          : <p>Waiting for a newer inspection of this source and directory.</p>}
          {comparison && comparison.notices.length > 0 && <p className="ws-baseline-note"><CircleAlert size={14} aria-hidden="true"/>Coverage or configuration notes apply.</p>}
        </div>
        {comparison && <Link className="ws-text-link" href={reportHref(comparison.current) + "?tab=changes"}>View changes<ArrowRight size={14} aria-hidden="true" /></Link>}
      </div>;
    })}
    {showPicker && <form className="ws-baseline-picker" onSubmit={save} aria-busy={pending}>
      <label className="ws-field">Reviewed report<select value={selected?.id ?? ""} disabled={pending} onChange={event => choose(event.target.value)}>
        <option value="">Choose a saved inspection…</option>
        {eligible.map(report => <option key={report.id} value={report.id}>{snapshotLabel(report)} · {scopeLabel(report)}{baselineIds.has(report.id) ? " · Current baseline" : ""}</option>)}
      </select></label>
      {selected && existing && existing.id !== selected.id && <p>This will replace the baseline for {scopeLabel(selected)} from {snapshotLabel(existing)}.</p>}
      <div className="ws-form-actions">
        <button className="ws-button ws-primary" type="submit" disabled={pending || !selected || existing?.id === selected.id || stale}>
          <BookmarkCheck size={15} aria-hidden="true" />{pending ? "Saving…" : existing ? "Replace baseline" : "Set reviewed baseline"}
        </button>
        {selected && <Link className="ws-text-link" href={reportHref(selected)}>Read report<ArrowRight size={14} aria-hidden="true" /></Link>}
      </div>
      {stale && <div role="alert" className="ws-notice">The baseline changed while you were choosing. <button type="button" className="ws-inline-button" onClick={() => choose("")}>Choose again</button></div>}
      {error && !stale && <p className="ws-notice is-error" role="alert">{error}</p>}
    </form>}
    {!eligible.length && <p className="ws-inline-empty">Save a completed inspection for this project to choose its baseline.</p>}
    {notice && <p className="ws-inline-empty" role="status">{notice}</p>}
  </section>;
}
