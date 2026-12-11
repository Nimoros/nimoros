"use client";

import Link from "next/link";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, ChevronRight, FileCode2, GitBranch, KeyRound, SquareTerminal, X } from "lucide-react";
import { marketV1, marketV11 } from "@/lib/fixtures";
import type { Finding, Report } from "@/lib/model";
import { ReviewTerminal } from "./ReviewTerminal";
import { findingLabels } from "./TerminalOutput";
import { defaultFinding, findingTarget } from "./terminal-commands";

const versions = [marketV1, marketV11];
const views = [
  { id: "trace", label: "Trace", icon: GitBranch },
  { id: "terminal", label: "Terminal", icon: SquareTerminal },
] as const;

function TraceView({ report, finding, onVersion, onFinding }: {
  report: Report;
  finding: Finding;
  onVersion: (report: Report) => void;
  onFinding: (finding: Finding) => void;
}) {
  const sourceDialog = useRef<HTMLDialogElement>(null);
  const sourceTrigger = useRef<HTMLButtonElement>(null);
  const sourceId = useId();
  const destinations = report.findings;
  const evidenceHref = `/app/reports/${report.id}?tab=evidence&finding=${finding.id}`;

  function restoreSourceFocus() {
    const focused = document.activeElement;
    if (focused === document.body || sourceDialog.current?.contains(focused)) {
      sourceTrigger.current?.focus({ preventScroll: true });
    }
  }

  return (
    <>
      <div className="demo-snapshot">
        <div className="demo-skill"><span>Sample skill</span><strong>{report.name}</strong></div>
        <div className="demo-versions" role="group" aria-label="Sample version">
          {versions.map(version => (
            <button key={version.id} type="button" aria-pressed={version.id === report.id} onClick={() => onVersion(version)}>
              {version.version}
            </button>
          ))}
        </div>
      </div>

      <div className="demo-map" data-count={destinations.length} data-status={finding.status}>
        <div className="demo-key">
          <span className="demo-key-icon"><KeyRound size={19} strokeWidth={1.55} aria-hidden="true" /></span>
          <span>Credential reference</span>
          <strong>{finding.credential}</strong>
        </div>

        <div className="demo-wires" aria-hidden="true">
          <span className="demo-wire-trunk" />
          {destinations.map(item => <span key={item.id} className="demo-wire" data-active={item.id === finding.id} />)}
        </div>

        <div className="demo-destinations" role="group" aria-label="Destinations">
          {destinations.map(item => (
            <button
              type="button" key={item.id} aria-pressed={item.id === finding.id} data-status={item.status}
              onClick={() => onFinding(item)}
            >
              <span className="demo-destination-label">{findingLabels[item.status]}</span>
              <strong>{findingTarget(item)}</strong>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>

      <div className="demo-finding">
        <div aria-live="polite">
          <p>{finding.title}</p>
          <span>{finding.file}:{finding.line}</span>
        </div>
        <button ref={sourceTrigger} type="button" onClick={() => sourceDialog.current?.showModal()}>
          <FileCode2 size={16} aria-hidden="true" /> Source
        </button>
      </div>

      <dialog
        ref={sourceDialog} className="demo-source-dialog" aria-labelledby={sourceId}
        onClose={restoreSourceFocus}
        onClick={event => { if (event.currentTarget === event.target) sourceDialog.current?.close(); }}
      >
        <header>
          <div><p>{finding.file}:{finding.line}</p><h3 id={sourceId}>{finding.title}</h3></div>
          <button autoFocus type="button" aria-label="Close source" onClick={() => sourceDialog.current?.close()}><X size={20} aria-hidden="true" /></button>
        </header>
        <pre><code>{finding.code}</code></pre>
        <p>{finding.impact}</p>
        <Link href={evidenceHref} className="demo-full-report">Open finding in report <ArrowUpRight size={15} aria-hidden="true" /></Link>
      </dialog>
    </>
  );
}

export function TraceDemo() {
  const [active, setActive] = useState<(typeof views)[number]["id"]>("trace");
  const [report, setReport] = useState(marketV11);
  const [selected, setSelected] = useState<string>();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const finding = report.findings.find(item => item.id === selected) ?? defaultFinding(report);

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = { ArrowLeft: 1 - index, ArrowRight: 1 - index, Home: 0, End: 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(views[next].id);
    tabs.current[next]?.focus();
  }

  return (
    <section className="trace-demo" id="product" aria-label="Interactive skill review">
      <header className="demo-toolbar">
        <span>Review demo</span>
        <div className="demo-tabs" role="tablist" aria-label="Demo view">
          {views.map(({ id: view, label, icon: Icon }, index) => (
            <button
              key={view} id={`${id}-tab-${view}`} type="button" role="tab"
              aria-controls={`${id}-panel-${view}`} aria-selected={active === view} tabIndex={active === view ? 0 : -1}
              ref={button => { tabs.current[index] = button; }}
              onClick={() => setActive(view)} onKeyDown={event => onTabKey(event, index)}
            >
              <Icon size={15} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </header>
      <div role="tabpanel" id={`${id}-panel-trace`} aria-labelledby={`${id}-tab-trace`} hidden={active !== "trace"}>
        {finding && <TraceView report={report} finding={finding} onFinding={item => setSelected(item.id)} onVersion={snapshot => {
          if (snapshot.id !== report.id) {
            setReport(snapshot);
            setSelected(undefined);
          }
        }} />}
      </div>
      <div role="tabpanel" id={`${id}-panel-terminal`} aria-labelledby={`${id}-tab-terminal`} hidden={active !== "terminal"}>
        <ReviewTerminal />
      </div>
    </section>
  );
}
