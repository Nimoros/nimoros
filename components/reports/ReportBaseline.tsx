"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Bookmark, ChevronRight, CircleAlert, FileCode2 } from "lucide-react";
import { baselineForReport, compareAccess, isNewerInspection, type AccessChange } from "@/lib/baseline-changes";
import type { Finding, Report } from "@/lib/model";
import { reviewService } from "@/lib/review";
import { useReportResource, useWorkspace } from "@/lib/use-review";
import { ResultTag } from "./ReportPanels";
import s from "./reports.module.css";

function snapshotLabel(report: Report) {
  const revision = report.revision?.slice(0, 8);
  return [report.version, revision && !report.version.includes(revision) ? revision : null,
    new Date(report.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })].filter(Boolean).join(" · ");
}

function findingLink(report: Report, finding: Finding) {
  return `/app/reports/${encodeURIComponent(report.id)}?${new URLSearchParams({ tab: "evidence", finding: finding.id })}`;
}

function Evidence({ label, report, finding, empty }: { label: string; report: Report; finding: Finding | null; empty: string }) {
  return <div className={s.changeEvidence}>
    <h4>{label}</h4>
    {finding ? <>
      <Link className={s.evidenceSource} href={findingLink(report, finding)}>
        <FileCode2 size={14} aria-hidden="true"/><span>{finding.file}:{finding.line}</span><ArrowRight size={13} aria-hidden="true"/>
      </Link>
      {finding.code && <pre><code>{finding.code}</code></pre>}
      <p>{finding.policyReference}</p>
    </> : <p>{empty}</p>}
  </div>;
}

const changeLabels = { added: "Added", changed: "Changed", removed: "Removed" } as const;
const pageSize = 10;

function ChangedAccess({ baseline, report, changes, target }: { baseline: Report; report: Report; changes: AccessChange[]; target: string | null }) {
  const selected = changes.findIndex(change => change.id === target);
  const [page, setPage] = useState(() => Math.max(0, Math.floor(selected / pageSize)));
  const pages = Math.ceil(changes.length / pageSize);
  const currentPage = Math.max(0, Math.min(page, pages - 1));
  const start = currentPage * pageSize;
  const targetRow = useRef<HTMLDetailsElement | null>(null);
  useEffect(() => {
    if (!target || !targetRow.current) return;
    targetRow.current.querySelector("summary")?.focus({ preventScroll: true });
    targetRow.current.scrollIntoView({ block: "nearest" });
  }, [target]);
  return <>
    {target && selected === -1 && <p className={s.panelDescription} role="status">This change is no longer in the current baseline comparison.</p>}
    {changes.length === 0 ? <p className={s.panelDescription}>The analyzed evidence shows the same access as the baseline.</p> :
      changes.slice(start, start + pageSize).map(change => {
        const currentFinding = change.after;
        const related = !change.before && change.relatedBefore;
        return <details key={change.id} className={s.changeRow} open={change.id === target || undefined} ref={change.id === target ? targetRow : undefined}>
          <summary><span className={s.changeKind}>{changeLabels[change.kind]}</span><span className={s.changeTitle}>{change.title}</span>
            {currentFinding && <ResultTag status={currentFinding.status}/>}<ChevronRight size={14} aria-hidden="true"/>
          </summary>
          <div className={s.changeBody}>
            <p>{change.detail}</p>
            {currentFinding && (currentFinding.status === "violation" || currentFinding.status === "review") &&
              <p className={s.policyReason}><strong>{currentFinding.title}.</strong> {currentFinding.impact}</p>}
            <div className={s.evidencePair}>
              <Evidence label={related ? "Baseline · related use" : "Baseline evidence"} report={baseline}
                finding={change.before ?? change.relatedBefore} empty="No matching access was recorded in the baseline."/>
              <Evidence label="This inspection" report={report} finding={currentFinding} empty="No matching access was recorded in this inspection."/>
            </div>
            <Link className={s.sectionLink} href={currentFinding ? findingLink(report, currentFinding) : `/app/reports/${encodeURIComponent(report.id)}#report-review`}>
              {currentFinding ? "Review current finding" : "Review this report"}<ArrowRight size={14} aria-hidden="true"/>
            </Link>
          </div>
        </details>;
      })}
    {pages > 1 && <div className={s.changePager}><span role="status">{start + 1}–{Math.min(start + pageSize, changes.length)} of {changes.length} changes</span>
      <div className={s.actions}><button type="button" className={s.button} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <button type="button" className={s.button} disabled={currentPage + 1 === pages} onClick={() => setPage(currentPage + 1)}>Next</button></div>
    </div>}
  </>;
}

export function ReportBaseline({ report, onOpen, target = null }: { report: Report; onOpen?: () => void; target?: string | null }) {
  const { workspace } = useWorkspace();
  const summary = baselineForReport(workspace, report);
  const resource = useReportResource(!onOpen && summary && isNewerInspection(report, summary) ? summary.id : "");
  const baseline = resource.report ?? summary;
  const isBaseline = baseline?.id === report.id;
  const comparison = useMemo(() => baseline && isNewerInspection(report, baseline) ? compareAccess(baseline, report) : null, [baseline, report]);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  if (resource.loading) return <p role="status">Loading baseline evidence…</p>;
  if (resource.error) return <p role="alert">{resource.error} <button type="button" className={s.button} onClick={resource.retry}>Retry</button></p>;
  const scope = report.scope || (report.provenance === "repository" ? "Entire repository" : "Entire source");
  async function updateBaseline() {
    if (pending) return;
    setPending(true);
    setNotice("");
    setError("");
    try {
      if (isBaseline) {
        await reviewService.removeBaseline(report.projectId, report.id);
        setNotice("Baseline removed.");
      } else {
        await reviewService.setBaseline(report.projectId, report.id, baseline?.id ?? null);
        setNotice("Reviewed baseline saved.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The baseline could not be updated.");
    } finally { setPending(false); }
  }

  const context = isBaseline ? "This report is the reviewed baseline for its source scope."
    : !baseline ? "Choose a reviewed report to track changes to access in this source scope."
    : !comparison ? "This inspection was recorded at or before the current baseline."
    : comparison.changes.length === 0 ? "No observed access changes since the baseline."
    : `${comparison.changes.length} access ${comparison.changes.length === 1 ? "change" : "changes"} since the baseline.`;

  if (onOpen) return <section className={s.panel}>
    <div className={s.panelHead}><h2>Access baseline</h2>
      <button type="button" className={s.sectionLink} onClick={onOpen}>{comparison ? "Review changes" : "Manage baseline"}<ArrowRight size={14} aria-hidden="true"/></button>
    </div>
    <p className={s.panelDescription}>{context}</p>
  </section>;

  const latest = isBaseline ? workspace.reports.find(other => isNewerInspection(other, report)) : undefined;
  const controls = <div className={s.baselineActions}>
    <p>{isBaseline ? "Newer inspections are compared with this snapshot."
      : baseline ? "Replace the reviewed reference for this source scope with the current report."
      : "Mark this report as reviewed to use its access as the reference for future inspections."}
      {!isBaseline && " Individual findings have their own review decisions."}</p>
    <div className={s.actions}>
      <button className={isBaseline ? s.button : s.primary} disabled={pending} onClick={() => void updateBaseline()} type="button">
        {pending ? "Updating…" : isBaseline ? "Remove baseline" : baseline ? "Replace baseline with this report" : "Set reviewed baseline"}
      </button>
      {latest && <Link className={s.sectionLink} href={`/app/reports/${encodeURIComponent(latest.id)}?tab=changes`}>View latest changes<ArrowRight size={14} aria-hidden="true"/></Link>}
    </div>
    {notice && <span role="status">{notice}</span>}
    {error && <span role="alert">{error}</span>}
  </div>;
  return <>
    <section className={s.panel}>
      <div className={s.panelHead}><h2>Reviewed baseline</h2><Bookmark size={17} aria-hidden="true"/></div>
      <dl className={s.baselineMeta}>
        <div><dt>Source scope</dt><dd>{scope}</dd></div>
        <div><dt>Baseline report</dt><dd>{baseline ?
          (isBaseline ? snapshotLabel(baseline) : <Link className={s.evidenceSource} href={`/app/reports/${encodeURIComponent(baseline.id)}?tab=changes`}>{snapshotLabel(baseline)}<ArrowRight size={13} aria-hidden="true"/></Link>)
          : "None selected"}</dd></div>
      </dl>
      {comparison ? <details className={s.baselineEdit}><summary>Change baseline</summary>{controls}</details> : controls}
    </section>
    {comparison ? <>
      {comparison.notices.length > 0 && <div className={s.configWarning}><CircleAlert size={17} aria-hidden="true"/><div>
        <strong>Comparison notes</strong><ul>{comparison.notices.map(text => <li key={text}>{text}</li>)}</ul>
      </div></div>}
      <section className={s.panel}>
        <div className={s.panelHead}><h2>Changes since baseline</h2><span className={s.count}>{comparison.changes.length}</span></div>
        <ChangedAccess key={JSON.stringify([comparison.baseline.id, target])} baseline={comparison.baseline} report={report} changes={comparison.changes} target={target}/>
      </section>
    </> : baseline && !isBaseline && <p className={s.panelDescription}>{context}</p>}
  </>;
}
