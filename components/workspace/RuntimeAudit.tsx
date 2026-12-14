"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { maxAuditBytes, parseRuntimeAudit, type RuntimeAuditExport } from "@/lib/runtime/audit-format";
import { PageHead } from "./WorkspaceUI";
import styles from "./RuntimeAudit.module.css";

const label = (value: string) => value === "timed_out" ? "Timed out" : value[0].toUpperCase() + value.slice(1);
const time = (value: string) => <time dateTime={value}>{new Date(value).toLocaleString("en")}</time>;

export function RuntimeAudit() {
  const [audit, setAudit] = useState<RuntimeAuditExport>();
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  async function load(file: File) {
    const current = ++sequence.current;
    setAudit(undefined); setFeedback(""); setBusy(true);
    try {
      if (file.size > maxAuditBytes) throw new Error("Choose an audit file up to 2 MiB.");
      const result = parseRuntimeAudit(await file.text());
      if (current === sequence.current) setAudit(result);
    } catch (cause) {
      if (current === sequence.current) setFeedback(cause instanceof Error ? cause.message : "Could not read this audit.");
    } finally { if (current === sequence.current) setBusy(false); }
  }
  return <>
    <PageHead title="Runtime activity" description="Review the observations your local isolated runner recorded. The audit file stays in this tab."/>
    <section className={"ws-panel " + styles.panel}>
      <h2>Open a local audit</h2>
      <p>On the device that ran the module, export its history with <code>npm run nimoros -- runtime audit --json --out audit.json</code>.</p>
      <label className="ws-field">Runtime audit file
        <input type="file" accept=".json,application/json" onChange={event => {
          const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void load(file);
        }}/>
      </label>
      <Link className="ws-text-link" href="/docs#runtime">Local runtime setup</Link>
      {busy && <p role="status">Reading audit file…</p>}
      {feedback && <p role="alert">{feedback}</p>}
    </section>
    {audit && <section className={"ws-panel " + styles.panel} aria-label="Runtime observations">
      <div className={styles.heading}><h2>Recorded runs</h2><button type="button" className="ws-button" onClick={() => setAudit(undefined)}>Clear audit</button></div>
      <p role="status">{audit.runs.length ? audit.runs.length + (audit.runs.length === 1 ? " run" : " runs") + " in this export." : "No runs were recorded."}</p>
      {audit.runs.map(run => <details key={run.id} className={styles.run}>
        <summary>{label(run.status)} · {time(run.startedAt)}</summary>
        <dl><dt>Run ID</dt><dd>{run.id}</dd><dt>Isolation backend</dt><dd>WebAssembly</dd>
          <dt>Approved skill digest</dt><dd><code>{run.digest}</code></dd><dt>Runtime policy digest</dt><dd><code>{run.policyDigest}</code></dd>
          <dt>Finished</dt><dd>{run.finishedAt ? time(run.finishedAt) : "Still active when exported"}</dd></dl>
        {run.events.length ? <ol>{run.events.map((event, index) => <li key={index}>{time(event.at)} · {label(event.operation)} · {label(event.type)}</li>)}</ol> : <p>No recorded events.</p>}
      </details>)}
    </section>}
  </>;
}
