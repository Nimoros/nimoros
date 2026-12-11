import Link from "next/link";
import { ArrowUpRight, ChevronRight, FileCode2 } from "lucide-react";
import { hasPartialCoverage, policyResult } from "@/lib/evaluation";
import type { Difference, Finding, Report } from "@/lib/model";
import { commandGuide, findingTarget, samples, type TerminalResult } from "./terminal-commands";

export const findingLabels: Record<Finding["status"], string> = {
  match: "Within policy",
  review: "Review required",
  violation: "Policy violation",
  unconfigured: "No policy",
};

type Selection = {
  report: Report;
  finding?: Finding;
};

function FindingRows({ report, findings, selection, select }: {
  report: Report;
  findings: Finding[];
  selection: Selection;
  select: (report: Report, finding: Finding) => void;
}) {
  return (
    <ul className="terminal-findings">
      {findings.map(finding => (
        <li key={finding.id}>
          <button
            type="button"
            aria-pressed={selection.report.id === report.id && selection.finding?.id === finding.id}
            onClick={() => select(report, finding)}
          >
            <span className="terminal-indicator" data-status={finding.status} aria-hidden="true" />
            <span className="terminal-target">{findingTarget(finding)}</span>
            <span className="terminal-finding-state" data-status={finding.status}>{findingLabels[finding.status]}</span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function DiffLines({ change, label }: { change: Difference; label: string }) {
  const rows = [
    { operation: "Added", sign: "+", values: change.added },
    { operation: "Removed", sign: "−", values: change.removed },
    { operation: "Changed", sign: "~", values: change.changed },
  ];
  return (
    <ul className="terminal-diff" aria-label={label}>
      {rows.flatMap(({ operation, sign, values }) => values.map(value => (
        <li key={operation + value} data-operation={operation}>
          <span aria-hidden="true">{sign}</span>
          <span className="terminal-sr">{operation} </span>
          <code>{value}</code>
        </li>
      )))}
    </ul>
  );
}

export function TerminalOutput({ result, selection, select, run }: {
  result: TerminalResult;
  selection: Selection;
  select: (report: Report, finding: Finding) => void;
  run: (command: string) => void;
}) {
  switch (result.kind) {
    case "inspect": {
      const { report } = result;
      const fileCount = report.coverage.analyzedFiles.length;
      return (
        <>
          <dl className="terminal-fields">
            <div><dt>Snapshot</dt><dd>{report.source}<span> @ {report.version}</span></dd></div>
            <div><dt>Policy</dt><dd>{report.policy ? `${report.policy.name} v${report.policy.version}` : "Not configured"}</dd></div>
            <div><dt>Coverage</dt><dd>{fileCount} {fileCount === 1 ? "file" : "files"} reviewed{hasPartialCoverage(report) ? " · Partial" : ""}</dd></div>
          </dl>
          <FindingRows report={report} findings={report.findings} selection={selection} select={select} />
          <p className="terminal-output-note">{policyResult(report)}</p>
        </>
      );
    }
    case "trace":
      return (
        <>
          <p className="terminal-output-note">{result.report.name} {result.report.version} · Credential destinations</p>
          {result.findings.length ? <FindingRows {...result} selection={selection} select={select} /> : <p>No matching credential uses in this snapshot.</p>}
        </>
      );
    case "compare":
      return (
        <>
          <p className="terminal-output-title">{result.after.name} <code>{result.before.version} → {result.after.version}</code></p>
          <DiffLines change={result.diff.destinations} label="Destination changes" />
          <DiffLines change={result.diff.credentialUses} label="Credential changes" />
          {!Object.values(result.diff.declarations).some(items => items.length) && <p className="terminal-output-note">Author declaration unchanged.</p>}
          <Link className="terminal-result-link" href={`/app/compare/${result.after.id}`}>Open full comparison <ArrowUpRight size={13} aria-hidden="true" /></Link>
        </>
      );
    case "evidence":
      return (
        <>
          <p className="terminal-output-title">{result.finding.title}</p>
          <div className="terminal-source">
            <p><FileCode2 size={14} aria-hidden="true" />{result.finding.file}:{result.finding.line}</p>
            <pre><code>{result.finding.code}</code></pre>
          </div>
          <p className="terminal-output-note">{result.finding.impact}</p>
        </>
      );
    case "help":
      return (
        <dl className="terminal-fields terminal-help">
          {commandGuide.map(command => <div key={command.name}><dt><code>{command.usage}</code></dt><dd>{command.description}</dd></div>)}
        </dl>
      );
    case "samples":
      return (
        <ul className="terminal-samples">
          {samples.map(sample => (
            <li key={sample.id}>
              <button type="button" onClick={() => run(`inspect ${sample.projectId}`)}>
                <code>{sample.projectId}</code>
                <span>{sample.projectId === "market-reader" ? "v1.0, v1.1" : sample.version}</span>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      );
    case "error":
      return <p className="terminal-error">{result.message}</p>;
    case "clear":
      return null;
  }
}
