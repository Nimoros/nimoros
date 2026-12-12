"use client";

import Link from "next/link";
import {
  Activity, ArrowRight, Check, ChevronRight, CircleAlert,
  CircleCheck, CircleHelp, Code2, Copy, FileCode2, FileSearch, Fingerprint,
  History, ListFilter, Shield, ShieldAlert, X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { hasPartialCoverage, policyResult } from "@/lib/review";
import { operationLabels, type AccessOperation, type Finding, type FindingStatus, type Report } from "@/lib/model";
import { languageCoverage, severityOf } from "@/lib/report-summary";
import { declarationStatus } from "@/lib/workspace";
import { ReportDecision } from "./ReportDecision";
import { InstalledStatus } from "./InstalledStatus";
import { UpstreamStatus } from "../workspace/Monitoring";
import s from "./reports.module.css";

const statusInfo = {
  match: { label: "Within policy", icon: CircleCheck },
  violation: { label: "Policy violation", icon: ShieldAlert },
  review: { label: "Review required", icon: CircleAlert },
  unconfigured: { label: "No policy", icon: CircleHelp },
} as const;

export function ResultTag({ status }: { status: FindingStatus }) {
  const { label, icon: Icon } = statusInfo[status];
  return <span className={`${s.tag} ${s[status]}`}><Icon size={13} />{label}</span>;
}

export function originLabel(finding: Finding) {
  if (finding.destination) {
    try { return new URL(finding.destination).host; } catch { return finding.destination; }
  }
  return finding.operation === "transaction" ? "Destination unspecified" : "Unknown destination";
}

export function operationLabel(value: string) {
  return Object.hasOwn(operationLabels, value) ? operationLabels[value as AccessOperation] : value;
}

function selectedFinding(report: Report) {
  return report.findings.find(item => item.status === "violation") ?? report.findings.find(item => item.status === "review") ?? report.findings[0];
}

export function CopyControl({ value, label = "Copy excerpt" }: { value: string; label?: string }) {
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Copied");
    } catch {
      setFeedback("Copy unavailable");
    }
  }
  return <button type="button" onClick={copy} aria-label={feedback || label} className={s.copy}>
    {feedback === "Copied" ? <Check size={14} /> : <Copy size={14} />}
    <span aria-live="polite">{feedback || label}</span>
  </button>;
}

export function StatusSummary({ report }: { report: Report }) {
  const policy = policyResult(report);
  const violations = policy === "Violations found";
  const partial = hasPartialCoverage(report);
  const executionSource = report.provenance === "repository" ? "Static repository analysis"
    : report.provenance === "zip" || report.importedFrom?.provenance === "zip" ? "Static analysis of uploaded ZIP"
    : report.provenance === "sample" ? "Static analysis of sample source" : report.importedFrom?.provenance === "local" || report.provenance === "local"
      ? "Static analysis of local source" : "Recorded in the report";
  return <div className={s.statusSummary} aria-label="Report status">
    <div className={s.policyResult}><span className={s.statusLabel}>{violations ? <ShieldAlert size={15} /> : <Shield size={15} />} Policy result</span>
      <strong>{policy}</strong>
      <small>{report.policy ? `${report.policy.name} · v${report.policy.version}` : "No selected policy"}</small>
    </div>
    <div><span className={s.statusLabel}><Activity size={15} /> Scan execution</span>
      <strong>{report.execution.charAt(0).toUpperCase() + report.execution.slice(1)}</strong>
      <small>{executionSource}</small>
    </div>
    <div><span className={s.statusLabel}><FileSearch size={15} /> Analysis coverage</span>
      <strong>{report.execution === "failed" ? "Failed" : partial ? "Partial coverage" : "Evaluated scope"}</strong>
      <small>{report.coverage.analyzedFiles.length} {report.coverage.analyzedFiles.length === 1 ? "file" : "files"} analyzed · {report.coverage.unresolvedDestinations.length} unresolved</small>
    </div>
    <div><span className={s.statusLabel}><Fingerprint size={15} /> Installed integrity</span>
      <InstalledStatus key={report.id} report={report} />
    </div>
    <div><span className={s.statusLabel}><History size={15} /> Upstream version</span>
      <UpstreamStatus key={report.id} report={report} />
    </div>
  </div>;
}

export function CoverageSummary({ report, onOpen }: { report: Report; onOpen?: () => void }) {
  const summary: [string, string[]][] = [
    ["Analyzed files", report.coverage.analyzedFiles],
    ["Languages checked", languageCoverage(report)],
    ["Unsupported files", report.coverage.unsupportedFiles],
    ["Excluded files", report.coverage.excludedFiles ?? []],
    ["Parse failures", report.coverage.parseFailures],
    ["Unresolved destinations", report.coverage.unresolvedDestinations],
    ["Analysis limits", report.coverage.limits],
  ];
  if (onOpen) return <section className={s.panel}>
    <div className={s.panelHead}><h2>Coverage</h2>
      <button type="button" className={s.sectionLink} onClick={onOpen}>View coverage details <ArrowRight size={14}/></button>
    </div>
    <dl className={s.overviewCoverage}>{summary.filter(([, values], i) => i === 0 || values.length > 0).map(([label, values]) =>
      <div key={label}><dt>{label}</dt><dd>{values.length}</dd></div>)}</dl>
  </section>;
  return <section className={s.panel}>
    <div className={s.panelHead}><div><span className={s.kicker}>Analysis scope</span><h2>Coverage details</h2></div><FileSearch size={22} /></div>
    <div className={s.coverageList}>{summary.map(([label, values]) => <div key={label}>
      <div className={s.coverageNumber}>{String(values.length).padStart(2, "0")}</div>
      <div><h3>{label}</h3>{values.length ? <ul>{values.map((value, i) => <li key={i}>{value}</li>)}</ul> : <p>None recorded.</p>}</div>
    </div>)}</div>
  </section>;
}

type EvidenceKind = "evidence" | "credential" | "operation" | "destination" | "policy";

function evidenceHeading(finding: Finding, report: Report, kind: EvidenceKind) {
  switch (kind) {
    case "credential": return finding.credential || "Source reference";
    case "operation": return operationLabel(finding.operation);
    case "destination": return originLabel(finding);
    case "policy": return report.policy?.name || "No selected policy";
    default: return finding.title;
  }
}

export function EvidencePanel({ report, finding, kind = "evidence" }: { report: Report; finding: Finding; kind?: EvidenceKind }) {
  const heading = evidenceHeading(finding, report, kind);
  const repository = report.provenance === "repository" && report.revision;
  const range = finding.endLine && finding.endLine > finding.line ? `–${finding.endLine}` : "";
  const location = <><FileCode2 size={14} />{finding.file}:{finding.line}{range}</>;
  const sourcePath = repository ? finding.file.split("/").map(encodeURIComponent).join("/") : "";
  return <article className={s.evidence} aria-label={`Evidence for ${heading}`}>
    <div className={s.evidenceIntro}><span className={s.kicker}><Fingerprint size={14} /> {severityOf(finding)} severity</span><ResultTag status={finding.status} /></div>
    <h3>{heading}</h3>
    <p>{finding.impact}</p>
    <div className={s.code}>
      <div className={s.codeHead}>
        {repository
          ? <a href={`${report.source}/blob/${report.revision}/${sourcePath}#L${finding.line}${range ? "-L" + finding.endLine : ""}`} target="_blank" rel="noreferrer">{location}</a>
          : <span>{location}</span>}
        <CopyControl key={finding.code} value={finding.code} />
      </div>
      <div className={s.codeBody} tabIndex={0} aria-label={repository ? "Redacted source excerpt" : "Source excerpt"}>
        {repository ? <code>{finding.code}</code> : finding.code.split("\n").map((line, i) => <div key={i}><span aria-hidden="true">{finding.line + i}</span><code>{line || " "}</code></div>)}
      </div>
    </div>
    <dl className={s.details}>
      <div><dt>Rule</dt><dd>{finding.rule}</dd></div>
      {finding.ruleId && <div><dt>Detection rule</dt><dd>{finding.ruleId} · v{finding.ruleVersion}</dd></div>}
      <div><dt>Declaration</dt><dd>{declarationStatus(report, finding.operation)}</dd></div>
      <div><dt>Source</dt><dd>{finding.credential || report.source}</dd></div>
      {finding.credentialSource && <div><dt>Credential read</dt><dd>{finding.credentialSource.provider}.{finding.credentialSource.reference} · {finding.credentialSource.file}:{finding.credentialSource.line}</dd></div>}
      {(finding.destination || finding.operation === "external_api") && <div><dt>Destination</dt><dd>{finding.destination ?? originLabel(finding)}</dd></div>}
      {finding.method && <div><dt>Method</dt><dd>{finding.method}</dd></div>}
      {finding.placement && <div><dt>Placement</dt><dd>{finding.placement}</dd></div>}
      {finding.headerName && <div><dt>Header</dt><dd>{finding.headerName}</dd></div>}
      <div><dt>Policy</dt><dd>{finding.policyReference}</dd></div>
      {finding.instructionChain && <div><dt>Inferred instruction chain</dt><dd>{finding.instructionChain.join(" → ")}</dd></div>}
      <div><dt>Confidence</dt><dd>{finding.confidence}</dd></div>
      {finding.reviewAction && <div><dt>Review action</dt><dd>{finding.reviewAction}</dd></div>}
    </dl>
    <ReportDecision report={report} finding={finding}/>
  </article>;
}

export function EvidenceSheet({ dialog, report, finding, kind, children }: { dialog: React.RefObject<HTMLDialogElement | null>; report: Report; finding: Finding; kind: EvidenceKind; children?: React.ReactNode }) {
  const id = useId();
  return <dialog ref={dialog} className={s.sheet} aria-labelledby={id} onClick={event => {
    if (event.target === event.currentTarget) dialog.current?.close();
  }}>
    <div className={s.sheetInner}>
      <div className={s.sheetHead}><strong id={id}>Finding evidence</strong><button type="button" onClick={() => dialog.current?.close()} className={s.iconBtn} aria-label="Close evidence"><X size={18} /></button></div>
      {children}
      <EvidencePanel report={report} finding={finding} kind={kind} />
    </div>
  </dialog>;
}

export function FindingsPanel({ report, initialFinding }: { report: Report; initialFinding?: string | null }) {
  const [selectedId, setSelectedId] = useState(() => report.findings.find(item => item.id === initialFinding)?.id ?? selectedFinding(report)?.id);
  const dialog = useRef<HTMLDialogElement>(null);
  const inlineEvidence = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(() => Math.max(0, Math.floor(report.findings.findIndex(item => item.id === selectedId) / 16)));
  const linkedFinding = initialFinding && report.findings.find(finding => finding.id === initialFinding)?.id;
  useEffect(() => {
    if (linkedFinding && inlineEvidence.current && !inlineEvidence.current.getClientRects().length && !dialog.current?.open) {
      dialog.current?.showModal();
    }
  }, [linkedFinding]);
  if (!report.findings.length) return <div className={s.empty}><FileSearch size={24} /><h3>No findings recorded</h3><p>See coverage for the files included in this report.</p></div>;
  const rows = report.findings.filter(item => (status === "all" || item.status === status) &&
    [item.title, item.file, item.credential, item.destination, item.api].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / 16) - 1));
  const pageRows = rows.slice(currentPage * 16, (currentPage + 1) * 16);
  const finding = pageRows.find(item => item.id === selectedId) ?? pageRows[0];
  function select(id: string) {
    setSelectedId(id);
    if (inlineEvidence.current && !inlineEvidence.current.getClientRects().length && !dialog.current?.open) dialog.current?.showModal();
  }
  return <div className={s.findingsSplit}>
    <div className={s.findingsList}>
      <div className={s.listHead}><span className={s.kicker}><ListFilter size={14} /> Findings</span><span className={s.count}>{rows.length}</span></div>
      <div className={s.findingFilters}>
        <input aria-label="Search findings" placeholder="Search evidence…" value={search} onChange={event => { setPage(0); setSearch(event.target.value); }}/>
        <select aria-label="Filter findings by policy" value={status} onChange={event => { setPage(0); setStatus(event.target.value); }}>
          <option value="all">All findings</option><option value="violation">Policy violations</option><option value="review">Requires review</option>
          <option value="match">Within policy</option><option value="unconfigured">Policy unconfigured</option>
        </select>
      </div>
      {!rows.length && <p className={s.panelDescription}>No findings match the filters.</p>}
      {pageRows.map(item => <button key={item.id} type="button" className={s.findingItem} aria-pressed={item.id === finding?.id} onClick={() => select(item.id)}>
        <ResultTag status={item.status} /><span className={s.findingTitle}>{item.title}<ChevronRight size={15} /></span>
        <small>{item.file}:{item.line}</small>
      </button>)}
      {rows.length > 16 && <div className={s.findingFilters}><button type="button" className={s.button} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <button type="button" className={s.button} disabled={(currentPage + 1) * 16 >= rows.length} onClick={() => setPage(currentPage + 1)}>Next</button></div>}
    </div>
    {finding && <>
      <div className={s.desktopEvidence} ref={inlineEvidence}><EvidencePanel key={finding.id} report={report} finding={finding} />
        <button type="button" className={s.button + " " + s.openEvidence} onClick={() => dialog.current?.showModal()}>Open evidence drawer <ArrowRight size={14}/></button></div>
      <EvidenceSheet dialog={dialog} report={report} finding={finding} kind="evidence" />
    </>}
  </div>;
}

export function MissingReport({ id }: { id: string }) {
  const imported = id.startsWith("preview-") || id.startsWith("imported-");
  return <section className={s.missing}>
    {imported ? <Code2 size={30} /> : <FileSearch size={30} />}
    <h1>{imported ? "Import this report again" : "Report unavailable"}</h1>
    <p>{imported ? "Open the original JSON to recover a report that is unavailable in this workspace." : "This workspace has no report with that identifier."}</p>
    <div className={s.actions}>{imported && <Link className={s.primary} href="/app/inspect?mode=local">Import report <ArrowRight size={15} /></Link>}<Link className={s.button} href="/app/reports">Back to reports <ArrowRight size={15} /></Link></div>
  </section>;
}
