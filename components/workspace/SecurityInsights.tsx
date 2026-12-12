"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { analyzeEvidence, analystQuestions, type AnalystAnswer } from "@/lib/analyst";
import type { dashboardSummary } from "@/lib/dashboard";
import { reportHref } from "./WorkspaceUI";

type Insight = ReturnType<typeof dashboardSummary>["insight"];

export default function SecurityInsights({ insight }: { insight: Insight }) {
  const { selected, baseline, credentialCount, affected, partial, newRequests } = insight;
  const question = baseline ? analystQuestions.changes : credentialCount ? analystQuestions.credentials : analystQuestions.summary;
  const local = useMemo(() => analyzeEvidence(selected, baseline ?? null, question).answer, [selected, baseline, question]);
  const [ranked, setRanked] = useState<AnalystAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const answer = ranked ?? local;
  const params = new URLSearchParams({ report: selected.id });
  if (baseline) params.set("before", baseline.id);

  async function rank() {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/analyst", {
        method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId: selected.id, beforeId: baseline?.id, question, consent: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not rank evidence.");
      setRanked(result);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not rank evidence.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="ws-panel ws-insights" aria-labelledby="insights-title">
    <header className="ws-panel-title">
      <h2 id="insights-title"><Sparkles size={19} aria-hidden="true" />Security insights</h2>
      <Link className="ws-text-link" href={"/app/analyst?" + params}>Ask Analyst <ArrowUpRight size={14} /></Link>
    </header>
    <div className="ws-insight-body">
      <p>{affected > 0 ? <><strong>{credentialCount} credential {credentialCount === 1 ? "finding" : "findings"}</strong> {credentialCount === 1 ? "needs" : "need"} review across {affected} {affected === 1 ? "skill" : "skills"}. </> :
        "No credential findings are awaiting review. "}
        {newRequests > 0 && <>The latest scans show <strong>{newRequests} new network {newRequests === 1 ? "request" : "requests"}</strong> compared with reviewed baselines. </>}
        {partial > 0 && <>{partial} {partial === 1 ? "skill has" : "skills have"} partial coverage.</>}
      </p>
      <div className="ws-insight-report">
        <Link className="ws-text-link" href={reportHref(selected)}>{selected.name}{selected.scope && " / " + selected.scope}<ArrowUpRight size={14} /></Link>
        <p>{answer.conclusion}</p>
        <small>{answer.source === "provider" ? "Evidence ranked by OpenAI" : "Local analysis"} · {answer.uncertainties[0]}</small>
      </div>
      {answer.evidence.length > 0 && <details>
        <summary>View evidence ({answer.evidence.length})</summary>
        <ol>{answer.evidence.map(evidence => <li key={evidence.id}>
          <Link className="ws-text-link" href={"/app/reports/" + encodeURIComponent(evidence.reportId) + "?" +
            new URLSearchParams({ tab: "evidence", finding: evidence.findingId })}>{evidence.file}:{evidence.line}</Link>
          <p>{evidence.explanation}</p>
        </li>)}</ol>
        {answer.source === "local" && <div className="ws-ranking">
          <p>Optional AI ranking sends operation types, policy outcomes, coverage and request classifications to OpenAI. Source text, file paths, credentials and domains stay private.</p>
          <button type="button" className="ws-button" onClick={rank} disabled={busy}>{busy ? "Ranking…" : "Rank evidence with OpenAI"}</button>
        </div>}
        {answer.notice && <p role="status">{answer.notice}</p>}
        {error && <p role="alert">{error}</p>}
      </details>}
    </div>
  </section>;
}
