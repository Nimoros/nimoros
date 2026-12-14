"use client";

import { useId, useState } from "react";
import { Check } from "lucide-react";
import { reviewService, type Decision, type Finding, type Report } from "@/lib/review";
import { useDecision, useWorkspace } from "@/lib/use-review";
import s from "./reports.module.css";

const labels: Record<Decision["action"], string> = {
  acknowledged: "Accepted", "changes-requested": "Changes requested", deferred: "Deferred", suppressed: "Suppressed",
};

function DecisionForm({ reportId, findingId, saved }: { reportId: string; findingId?: string; saved: Decision | null }) {
  const [action, setAction] = useState<Decision["action"]>(saved?.action ?? "acknowledged");
  const [reason, setReason] = useState(saved?.reason ?? "");
  const [expires, setExpires] = useState("");
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  return <form className={s.decisionForm} aria-busy={pending} onSubmit={async event => {
    event.preventDefault();
    if (pending || !reason.trim()) return;
    setStatus("");
    setPending(true);
    try {
      const expiresAt = action === "suppressed" && expires ? new Date(expires).toISOString() : undefined;
      await reviewService.saveDecision(reportId, { action, reason: reason.trim(), expiresAt }, findingId);
      setStatus("Decision saved.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Could not save the decision."); }
    finally { setPending(false); }
  }}>
    <label>Decision<select disabled={pending} value={action} onChange={event => setAction(event.target.value as Decision["action"])}>
      {Object.entries(labels).filter(([key]) => key !== "suppressed" || Boolean(findingId)).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
    </select></label>
    <label>Reason<textarea required disabled={pending} maxLength={4000} value={reason} rows={2} placeholder="Explain your review decision"
      onChange={event => setReason(event.target.value)}/></label>
    {action === "suppressed" && <label>Expires at<input type="datetime-local" value={expires} onChange={event => setExpires(event.target.value)}/></label>}
    <div><button className={s.button} type="submit" disabled={pending}><Check size={15}/>{pending ? "Saving…" : "Save decision"}</button><span role="status">{status}</span></div>
  </form>;
}

export function ReportDecision({ report, finding }: { report: Report; finding?: Finding }) {
  const saved = useDecision(report.id, finding?.id);
  const persisted = useWorkspace().workspace.reports.some(item => item.id === report.id);
  const id = useId();
  if (!persisted && !saved) return null;
  return <section id={finding ? undefined : "report-review"} aria-labelledby={id} className={finding ? s.findingReview : s.panel}>
    <div className={s.panelHead}><div><span className={s.kicker}><Check size={14}/>Reviewer decision</span>
      <h2 id={id}>{saved ? labels[saved.action] : "Record a decision"}</h2></div></div>
    {saved && <p className={s.panelDescription}>{saved.reason}
      {saved.actor && <small> · {saved.actor}</small>}
      {saved.recordedAt && <small> · {new Date(saved.recordedAt).toLocaleString("en")}</small>}
      {saved.expiresAt && <small> · Expires {new Date(saved.expiresAt).toLocaleString("en")}</small>}</p>}
    {persisted && <DecisionForm key={saved?.recordedAt ?? finding?.id ?? "report"} reportId={report.id} findingId={finding?.id} saved={saved}/>}
  </section>;
}
