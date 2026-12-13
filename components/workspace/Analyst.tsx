"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { analyzeEvidence, analystQuestions, type AnalystAnswer } from "@/lib/analyst";
import { useReportResource, useReports, useWorkspace } from "@/lib/use-review";
import { comparableReports } from "@/lib/workspace";
import { PageHead } from "./WorkspaceUI";
import s from "./Analyst.module.css";

export default function Analyst() {
  const { workspace } = useWorkspace();
  const params = useSearchParams();
  const requested = params.get("report") || "";
  const resource = useReportResource(requested);
  const reports = useReports();
  const [reportId, setReportId] = useState(requested || reports[0]?.id || "");
  const [base, setBase] = useState(params.get("before") || "");
  const [question, setQuestion] = useState<string>(params.get("before") ? analystQuestions.changes : analystQuestions.summary);
  const [consent, setConsent] = useState(false);
  const [answer, setAnswer] = useState<AnalystAnswer | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const selected = reports.find(r => r.id === reportId);
  const comparable = selected ? reports.filter(r => r.id !== selected.id && comparableReports(selected, r)) : [];
  const baseReport = comparable.find(r => r.id === base);
  const persisted = selected && workspace.reports.some(r => r.id === selected.id) &&
    (!base || workspace.reports.some(r => r.id === base));
  function clear() { setAnswer(null); setError(""); setConsent(false); }
  async function ask(event: FormEvent) {
    event.preventDefault();
    if (!selected || busy || !question.trim()) return;
    if (base && !baseReport) { setError("The selected base snapshot is unavailable for this comparison."); return; }
    if (!persisted) {
      setAnswer(analyzeEvidence(selected, baseReport ?? null, question).answer); setError(""); return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setAnswer(null); setError("");
    try {
      const response = await fetch("/api/analyst", { method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reportId, ...(base && { beforeId: base }), question, consent }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The explanation could not be loaded.");
      if (!controller.signal.aborted) setAnswer(data);
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "The explanation could not be loaded."); }
    finally { if (!controller.signal.aborted) { setBusy(false); setConsent(false); } }
  }
  if (resource.loading) return <p role="status">Loading inspection evidence…</p>;
  if (resource.error) return <p role="alert">{resource.error} <button type="button" className="ws-button" onClick={resource.retry}>Retry</button></p>;
  return <><PageHead title="Security analyst" description="Ask about the static evidence in a saved report or comparison."/>
    {!reports.length ? <div className="ws-panel ws-empty"><p>Save an inspection report to ask about its evidence.</p><Link className="ws-button" href="/app/inspect">Inspect a skill</Link></div> :
      <form className={"ws-panel " + s.panel} onSubmit={ask}><fieldset disabled={busy} className={s.fieldset}>
        <div className={s.row}><label className="ws-field">Report<select value={reportId} onChange={event => { setReportId(event.target.value); setBase(""); clear(); }}>
          {!selected && <option value={reportId}>Unavailable snapshot</option>}
          {reports.map(r => <option key={r.id} value={r.id}>{r.name} · {r.version}</option>)}</select></label>
          <label className="ws-field">Compare against<select value={base} onChange={event => { setBase(event.target.value); clear(); }}>
            <option value="">Single report</option>{base && !comparable.some(r => r.id === base) && <option value={base}>Unavailable snapshot</option>}
            {comparable.map(r => <option key={r.id} value={r.id}>{r.name} · {r.version}</option>)}</select></label></div>
        <label className="ws-field">Question<select aria-label="Suggested question" value={Object.values(analystQuestions).includes(question as typeof analystQuestions.summary) ? question : ""}
          onChange={event => { setQuestion(event.target.value); clear(); }}><option value="">Custom question</option>
          {Object.values(analystQuestions).map(text => <option key={text}>{text}</option>)}</select></label>
        <label className="ws-field">Ask about this evidence<textarea required maxLength={400} rows={2} value={question}
          onChange={event => { setQuestion(event.target.value); clear(); }}/></label>
        {persisted ? <label className={s.consent}><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/>
          Use OpenAI to rank evidence for this answer</label> : <p>Temporary reports and sample evidence are explained locally in this tab.</p>}
        {consent && <p>OpenAI receives the topic, temporary evidence IDs, operation types, policy outcomes, coverage, and request classifications. Your question, file paths, source text, credential names, and domains stay in this workspace.</p>}
        {!selected && <p role="alert">The requested report is unavailable in this workspace.</p>}
        <button className="ws-button ws-primary" type="submit" disabled={!selected || !question.trim()}>{busy ? "Reading evidence…" : "Explain evidence"}</button>
      </fieldset></form>}
    {error && <p role="alert" className="ws-notice is-error">{error}</p>}
    {answer && <section className={"ws-panel " + s.panel} aria-label="Analyst answer" aria-live="polite">
      <h2>{answer.source === "provider" ? "Evidence ranked by OpenAI" : "Local explanation"}</h2><p>{answer.conclusion}</p>
      {answer.notice && <p role="status">{answer.notice}</p>}
      {!!answer.evidence.length && <div><h3>Evidence</h3><ol>{answer.evidence.map(e => <li key={e.id}>
        <Link className="ws-text-link" href={"/app/reports/" + encodeURIComponent(e.reportId) + "?" + new URLSearchParams({ tab: "evidence", finding: e.findingId })}>
          {e.id} · {e.file}:{e.line}</Link><p>{e.explanation}</p></li>)}</ol></div>}
      <div><h3>Uncertainties</h3><ul>{answer.uncertainties.map(item => <li key={item}>{item}</li>)}</ul></div>
      <div><h3>Suggested next steps</h3><ul>{answer.nextSteps.map(item => <li key={item}>{item}</li>)}</ul></div>
    </section>}
  </>;
}
