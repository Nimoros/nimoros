"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Braces, Download, FileCode2, FileJson, FileText, GitCompareArrows, Save, Shield, Tag } from "lucide-react";
import { exportJson, exportMarkdown, reviewService } from "@/lib/review";
import { useDecision, useReportResource, useReports, useWorkspace } from "@/lib/use-review";
import type { Report } from "@/lib/model";
import { provenanceLabel } from "@/lib/report-summary";
import { comparableReports, isDemoReport } from "@/lib/workspace";
import { CoverageSummary, FindingsPanel, MissingReport, operationLabel, StatusSummary } from "./ReportPanels";
import { InteractiveAccessMap } from "./InteractiveAccessMap";
import { ReportDecision } from "./ReportDecision";
import { ReportModule } from "./ReportModules";
import { ReportBaseline } from "./ReportBaseline";
import { PublicSharing } from "./PublicSharing";
import { WatchReportLink } from "../workspace/Monitoring";
import s from "./reports.module.css";

const tabs = [
  ["overview", "Overview"], ["findings", "Findings"], ["access", "Access"], ["access-map", "Access map"], ["credentials", "Credentials"],
  ["network", "Network"], ["web3", "Web3"], ["evidence", "Evidence"], ["coverage", "Coverage"], ["changes", "Changes"],
] as const;

function DeclarationSummary({ report }: { report: Report }) {
  const operations = Array.from(new Set(report.findings.filter(item => item.operation !== "instruction_review").map(item => item.operation)));
  return <section className={s.panel}>
    <div className={s.panelHead}><h2>Access at a glance</h2></div>
    <div className={s.declarations}>
      <div><Tag size={15} aria-hidden="true" /><h3>Author declaration</h3><p>{report.declaration === null ? "Unknown" : report.declaration.map(operationLabel).join(", ") || "No declared operations"}</p></div>
      <div><Braces size={15} aria-hidden="true" /><h3>Code evidence</h3><p>{operations.map(operationLabel).join(", ") || "No supported operations observed"}</p></div>
      <div><Shield size={15} aria-hidden="true" /><h3>User policy</h3><p>{report.policy?.name ?? "Not configured"}{report.policy && ` · v${report.policy.version}`}</p></div>
    </div>
  </section>;
}

function downloadReport(contents: string, id: string, extension: "json" | "md") {
  const url = URL.createObjectURL(new Blob([contents], { type: extension === "json" ? "application/json" : "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `nimoros-${id}.${extension}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ReportTabs({ report, comparable, supportsBaseline }: { report: Report; comparable: boolean; supportsBaseline: boolean }) {
  const query = useSearchParams();
  const active = tabs.find(([id]) => id === query.get("tab"))?.[0] ?? "overview";
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const prefix = useId();
  function select(tab: (typeof tabs)[number][0]) {
    const url = new URL(window.location.href);
    if (tab !== "changes") url.searchParams.delete("change");
    if (tab !== "evidence" && tab !== "findings") url.searchParams.delete("finding");
    if (tab === "overview") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    window.history.replaceState(null, "", url.toString());
  }
  return <>
    <label className={s.sectionPicker}>Report section
      <select value={active} aria-controls={`${prefix}-panel`} onChange={event => {
        const section = tabs.find(([id]) => id === event.target.value);
        if (section) select(section[0]);
      }}>
        {tabs.map(([tab, label]) => <option value={tab} key={tab}>{label}</option>)}
      </select>
    </label>
    <div role="tablist" aria-label="Report sections" className={s.tabs}>
      {tabs.map(([tab, label], i) => <button type="button" key={tab} role="tab" aria-selected={active === tab} tabIndex={active === tab ? 0 : -1}
        id={`${prefix}-${tab}`} aria-controls={`${prefix}-panel`} ref={el => { buttons.current[i] = el; }} onClick={() => select(tab)}
        onKeyDown={event => {
          const next = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          select(tabs[next][0]);
          buttons.current[next]?.focus();
        }}>{label}</button>)}
    </div>
    <div role="tabpanel" className={s.tabPanel} id={`${prefix}-panel`} aria-labelledby={`${prefix}-${active}`} tabIndex={0}>
      {active === "overview" && <>
        <div className={s.overviewGrid}>
          <DeclarationSummary report={report} />
          <CoverageSummary report={report} onOpen={() => select("coverage")}/>
        </div>
        {supportsBaseline && <ReportBaseline report={report} onOpen={() => select("changes")}/>}
        <ReportDecision report={report}/>
      </>}
      {(active === "access" || active === "credentials" || active === "network" || active === "web3") && <ReportModule mode={active} report={report}/>}
      {active === "access-map" && <InteractiveAccessMap report={report}/>}
      {(active === "evidence" || active === "findings") && <section className={s.panel}>
        <div className={s.panelHead}><h2>{active === "evidence" ? "Finding evidence" : "Findings"}</h2></div>
        <FindingsPanel key={query.get("finding") ?? ""} report={report} initialFinding={query.get("finding")}/>
      </section>}
      {active === "coverage" && <CoverageSummary report={report} />}
      {active === "changes" && (supportsBaseline ? <ReportBaseline report={report} target={query.get("change")} /> :
        <div className={s.empty}><GitCompareArrows size={22}/><h3>Snapshot changes</h3>
        {report.id.startsWith("preview-") && !isDemoReport(report) && <p>Save this report to the workspace to manage its access baseline.</p>}
        {comparable ? <Link className={s.button} href={`/app/compare/${report.id}`}>Compare versions <ArrowRight size={15}/></Link>
          : <p>Inspect or import a second snapshot from the same project and source scope.</p>}</div>)}
    </div>
  </>;
}

function SnapshotDetails({ report }: { report: Report }) {
  return <details className={s.snapshotDetails}>
    <summary>Snapshot details</summary>
    <dl className={s.details}>
      <div><dt>Report ID</dt><dd>{report.id}</dd></div>
      {report.revision && <div><dt>Commit</dt><dd>{report.revision}</dd></div>}
      {report.requestedRef !== undefined && <div><dt>Requested ref</dt><dd>{report.requestedRef || "Default branch"}</dd></div>}
      {report.scope && <div><dt>Scope</dt><dd>{report.scope}</dd></div>}
      {report.digest && <div><dt>Digest</dt><dd>{report.digest}</dd></div>}
      {report.manifestDigest && report.provenance === "repository" && <div><dt>Installed manifest SHA-256 (v1)</dt><dd>{report.manifestDigest}</dd></div>}
      <div><dt>Recorded</dt><dd><time dateTime={report.createdAt}>{new Date(report.createdAt).toLocaleString("en")}</time></dd></div>
      <div><dt>Analysis engine</dt><dd>{report.engine}</dd></div>
      <div><dt>Ruleset</dt><dd>{report.ruleset}</dd></div>
    </dl>
  </details>;
}

function ReportView({ report }: { report: Report }) {
  const router = useRouter();
  const query = useSearchParams();
  const saved = useDecision(report.id);
  const reports = useReports();
  const { workspace, localFindingDecisions } = useWorkspace();
  const findingDecisions = workspace.findingDecisions[report.id] ?? localFindingDecisions[report.id];
  const persisted = workspace.reports.some(item => item.id === report.id);
  const comparable = reports.some(item => item.id !== report.id && comparableReports(item, report));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  async function saveReport() {
    setSaving(true); setFeedback("");
    try {
      const savedReport = await reviewService.importReport(exportJson(report, saved, findingDecisions));
      router.replace(`/app/reports/${savedReport.id}`);
    } catch (error) { setFeedback(error instanceof Error ? error.message : "Could not save this report."); }
    finally { setSaving(false); }
  }
  function download(format: "json" | "markdown") {
    downloadReport(format === "json" ? exportJson(report, saved, findingDecisions) : exportMarkdown(report, saved, findingDecisions), report.id, format === "json" ? "json" : "md");
    if (persisted) void reviewService.recordExport(report.id, format).catch(() => setFeedback("The report downloaded. Workspace activity could not be updated."));
  }
  const filters = query.get("from");
  const back = filters && filters.startsWith("/app/reports?") ? filters : "/app/reports";
  const reinspect = report.provenance === "repository" ? new URLSearchParams({
    repository: report.source, ref: report.requestedRef ?? report.revision ?? "", scope: report.scope ?? "",
  }) : null;
  return <div className={s.page}>
    <header className={s.reportHead}>
      <Link href={back} className={s.back}><ArrowLeft size={14} />Reports</Link>
      <div className={s.pageHeader}><div><span className={s.kicker}><FileCode2 size={14} />{provenanceLabel(report)}{report.id.startsWith("preview-") && " · In this tab"}</span>
        <h1>{report.name} <small>{report.version}</small></h1><p className={s.sourceLine}>{report.source}</p></div>
        <div className={s.actions}><Link className={s.button} href={"/app/analyst?report=" + encodeURIComponent(report.id)}>Explain</Link>{comparable && <Link className={s.primary} href={`/app/compare/${report.id}`}><GitCompareArrows size={16} />Compare versions</Link>}
          {reinspect && <Link className={s.button} href={"/app/inspect?" + reinspect}>Inspect again</Link>}
          <WatchReportLink report={report} />
          {report.id.startsWith("preview-") && <button type="button" className={s.primary} disabled={saving} onClick={() => void saveReport()}><Save size={15}/>{saving ? "Saving…" : "Save to workspace"}</button>}
        </div>
      </div>
    </header>
    <StatusSummary report={report} />
    <ReportTabs report={report} comparable={comparable} supportsBaseline={persisted && report.execution === "completed" && !isDemoReport(report)} />
    <SnapshotDetails report={report} />
    {persisted && report.provenance === "repository" && report.execution === "completed" && !isDemoReport(report) && <PublicSharing reportId={report.id} />}
    <div className={s.exportBar}><div><Download size={16} /><strong>Export report</strong></div><div className={s.actions}>
      <button type="button" className={workspace.settings.exportFormat === "json" ? s.primary : s.button} onClick={() => download("json")}><FileJson size={15} />JSON</button>
      <button type="button" className={workspace.settings.exportFormat === "markdown" ? s.primary : s.button} onClick={() => download("markdown")}><FileText size={15} />Markdown</button>
    </div></div>
    {feedback && <p className={s.panelDescription} role="status">{feedback}</p>}
    {report.provenance === "repository" && <Link className={s.back} href={`/app/projects/${report.projectId}/policy`}>View project policy <ArrowRight size={14} /></Link>}
  </div>;
}

export function ReportDetail({ id }: { id: string }) {
  const { report, loading, error, retry } = useReportResource(id);
  if (loading) return <p role="status">Loading inspection evidence…</p>;
  if (error) return <div className={s.empty} role="alert"><p>{error}</p><button type="button" className={s.button} onClick={retry}>Try again</button></div>;
  return report ? <ReportView report={report} key={report.id} /> : <MissingReport id={id} />;
}
