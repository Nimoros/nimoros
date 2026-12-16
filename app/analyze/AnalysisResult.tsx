"use client";

import Link from "next/link";
import {
  ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, FileArchive, FileSearch,
  GitBranch, ShieldAlert, ShieldCheck, ShieldQuestion,
} from "lucide-react";
import { useState } from "react";
import { StaticRisk } from "@/components/reports/StaticRisk";
import { coverageCounts, coverageLabel, hasPartialCoverage, policyResult } from "@/lib/evaluation";
import { operationLabels, type Finding, type Report } from "@/lib/model";
import { languageCoverage, provenanceLabel, severityOf } from "@/lib/report-summary";
import styles from "./result.module.css";

const findingStates = {
  violation: { label: "Policy violation", icon: ShieldAlert, rank: 0 },
  review: { label: "Review required", icon: CircleAlert, rank: 1 },
  unconfigured: { label: "No policy", icon: ShieldQuestion, rank: 2 },
  match: { label: "Within policy", icon: ShieldCheck, rank: 3 },
} as const;

const verdictStates = {
  "Violations found": "violation",
  "Review required": "review",
  "Incomplete coverage": "review",
  "No source evaluated": "review",
  "Not configured": "unconfigured",
  "None found in evaluated scope": "match",
} as const;
const severityRank = { high: 0, medium: 1, low: 2, info: 3 };
const pageSize = 6;

function FindingRow({ finding }: { finding: Finding }) {
  const state = findingStates[finding.status];
  const operation = operationLabels[finding.operation];
  const location = finding.file + ":" + finding.line +
    (finding.endLine && finding.endLine > finding.line ? "–" + finding.endLine : "");

  return (
    <details className={styles.finding}>
      <summary>
        <span className={styles.findingText}>
          <strong>{finding.status === "unconfigured" ? operation : finding.title}</strong>
          <small>{location}</small>
        </span>
        <span className={styles.tag} data-tone={finding.status}>
          <state.icon size={14} aria-hidden="true" /> {state.label}
        </span>
        <ChevronDown className={styles.chevron} size={16} aria-hidden="true" />
      </summary>
      <div className={styles.evidence}>
        <p>{finding.impact}</p>
        <dl className={styles.facts}>
          <div><dt>Operation</dt><dd>{operation}</dd></div>
          {(finding.destination || finding.operation === "external_api") && <div><dt>Destination</dt><dd>{finding.destination || "Unresolved"}</dd></div>}
          {finding.credential && <div><dt>Credential</dt><dd>{finding.credential}</dd></div>}
          <div><dt>Policy</dt><dd>{finding.policyReference}</dd></div>
          {finding.confidence && <div><dt>Evidence basis</dt><dd>{finding.confidence}</dd></div>}
        </dl>
        {finding.code && <div className={styles.excerpt}>
          <span>Source excerpt</span>
          <pre><code>{finding.code}</code></pre>
        </div>}
      </div>
    </details>
  );
}

function Findings({ report }: { report: Report }) {
  const [page, setPage] = useState(0);
  const findings = [...report.findings].sort((a, b) =>
    findingStates[a.status].rank - findingStates[b.status].rank || severityRank[severityOf(a)] - severityRank[severityOf(b)]);
  const first = page * pageSize;
  const pageItems = findings.slice(first, first + pageSize);
  return (
    <section className={styles.findings} aria-labelledby="analysis-findings-title">
      <h2 id="analysis-findings-title">Findings</h2>
      {pageItems.map(finding => <FindingRow key={finding.id} finding={finding} />)}
      {!findings.length && <p className={styles.empty}>No findings recorded in this inspection.</p>}
      {findings.length > pageSize && <nav className={styles.pagination} aria-label="Finding pages">
        <span aria-live="polite">{first + 1}–{first + pageItems.length} of {findings.length}</span>
        <button type="button" aria-label="Previous findings" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={16} /></button>
        <button type="button" aria-label="Next findings" disabled={first + pageItems.length >= findings.length} onClick={() => setPage(page + 1)}><ChevronRight size={16} /></button>
      </nav>}
    </section>
  );
}

function Coverage({ report }: { report: Report }) {
  const { coverage } = report;
  const groups: [string, string[]][] = [
    ["Languages checked", languageCoverage(report)],
    ["Parse failures", coverage.parseFailures],
    ["Unresolved destinations", coverage.unresolvedDestinations],
    ["Analysis limits", coverage.limits],
    ["Unsupported files", coverage.unsupportedFiles],
    ["Excluded files", coverage.excludedFiles ?? []],
    ["Analyzed files", coverage.analyzedFiles],
  ];
  return (
    <details className={styles.coverage}>
      <summary>
        <FileSearch size={18} aria-hidden="true" /><strong>Coverage</strong>
        <span>{coverageLabel(report)}</span>
        <ChevronDown className={styles.chevron} size={16} aria-hidden="true" />
      </summary>
      <div className={styles.coverageBody}>
        {!coverage.analyzedFiles.length && <p>The inspection recorded no analyzed files.</p>}
        {report.execution !== "completed" && <p>Scan status · {report.execution}</p>}
        {groups.filter(([, values]) => values.length > 0).map(([label, values]) => (
          <div key={label}>
            <h4>{label} <span>({values.length})</span></h4>
            <ul>{values.map((value, index) => <li key={index}>{value}</li>)}</ul>
          </div>
        ))}
      </div>
    </details>
  );
}

export function AnalysisResult({ report }: { report: Report }) {
  const verdict = policyResult(report);
  const state = verdictStates[verdict];
  const VerdictIcon = findingStates[state].icon;
  const SourceIcon = report.provenance === "zip" ? FileArchive : GitBranch;
  const count = report.findings.length;
  const files = report.coverage.analyzedFiles.length;

  return (
    <article className={styles.paper} aria-labelledby="analysis-result-title">
      <header className={styles.header}>
        <div className={styles.meta}>
          <div>
            <span><SourceIcon size={16} aria-hidden="true" />{provenanceLabel(report)}</span>
            <small>{report.version}</small>
          </div>
          <Link href={"/app/reports/" + encodeURIComponent(report.id)}>Open in workspace <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </div>
        <h1 id="analysis-result-title">{report.name}</h1>
        <p className={styles.source}>{report.source}{report.scope && ` · ${report.scope}`}</p>
      </header>

      <div className={styles.overview}>
        <div className={styles.verdict} data-tone={state}>
          <span><VerdictIcon size={15} aria-hidden="true" /> Policy result</span>
          <strong>{state === "match" ? "No violations in evaluated scope" : verdict}</strong>
          {report.policy && <small>{report.policy.name} · v{report.policy.version}</small>}
        </div>
        <dl className={styles.stats}>
          <div><dt>{count === 1 ? "Finding" : "Findings"}</dt><dd>{count}</dd></div>
          <div><dt>{files === 1 ? "File analyzed" : "Files analyzed"}</dt><dd>{files}</dd></div>
        </dl>
      </div>
      {hasPartialCoverage(report) && <div className={styles.coverageWarning}>
        <strong>{coverageCounts(report)}</strong>
        {files > 0 && verdict !== "Incomplete coverage" && " · Partial coverage"}
        {!files && <p>Include a <Link href="/docs#scope">supported source file</Link> or a SKILL.md and scan again.</p>}
      </div>}
      <StaticRisk report={report} />
      {(files > 0 || count > 0) && <Findings key={report.id} report={report} />}
      <Coverage report={report} />
    </article>
  );
}
