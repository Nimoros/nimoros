"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, Trash2 } from "lucide-react";
import type { Report } from "@/lib/model";
import { refreshWorkspace } from "@/lib/store";
import { formatDate } from "./WorkspaceUI";
import styles from "./preferences.module.css";

type Retention = { days: number; context: string };

async function dataRequest(body?: object) {
  const response = await fetch("/api/workspace/data",body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : { cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Could not load data controls.");
  return result;
}

export function DataControls({ reports }: { reports: Report[] }) {
  const [saved, setSaved] = useState<Retention | null>(null);
  const [days, setDays] = useState(0);
  const [reportId, setReportId] = useState("");
  const [deleting, setDeleting] = useState<"report" | "workspace" | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const report = reports.find(row => row.id === reportId);

  useEffect(() => {
    let current = true;
    dataRequest().then(value => {
      if (current) { setSaved(value); setDays(value.days); }
    }).catch(() => { if (current) setNotice("Data controls are unavailable. Reload Settings to retry."); });
    return () => { current = false; };
  }, []);

  function choose(action: typeof deleting) {
    setDeleting(action);
    setNotice("");
    setConfirm("");
  }

  async function apply(action: "report" | "workspace" | "retention") {
    if (!saved || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await dataRequest({ action, context: saved.context, id: reportId, confirm, days });
      if (action === "workspace") {
        try {
          localStorage.removeItem("flowmead.workspace.v1");
          localStorage.removeItem("rillvet.workspace.v1");
          localStorage.setItem("nimoros.session-change", crypto.randomUUID());
        } catch { /* Storage may be disabled. Server deletion already succeeded. */ }
        window.location.replace("/");
        return;
      }
      if (action === "retention") {
        setSaved(result);
        setNotice("Report retention saved.");
      } else {
        setReportId("");
        choose(null);
        setNotice("Report deleted.");
        await refreshWorkspace();
      }
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not save changes."); }
    finally { setBusy(false); }
  }

  return <section aria-labelledby="data-controls" className={`ws-panel ${styles.preferences} ${styles.viewer}`}>
    <h2 id="data-controls">Privacy and data</h2>
    <p>Saved reports stay in this workspace until you delete them or set an expiry. <Link href="/privacy" className="ws-text-link">Privacy details <ArrowUpRight size={14}/></Link></p>
    <fieldset className={styles.controls} disabled={busy || !saved || Boolean(deleting)}>
      <label className="ws-field">Keep reports<select value={days} onChange={e=>setDays(Number(e.target.value))}>
        <option value={0}>Until I delete them</option>
        {[7,30,90,365].map(value => <option key={value} value={value}>For {value} days</option>)}
      </select></label>
      <button type="button" className="ws-button" disabled={saved?.days === days} onClick={()=>apply("retention")}>Save retention</button>
    </fieldset>
    {days > 0 && <p>Starting one full period after you save, scheduled cleanup removes reports older than {days} days, including reviews, linked watches and published snapshots. Imported reports use their original date.</p>}
    <fieldset className={styles.controls} disabled={busy || !saved || Boolean(deleting)}>
      <label className="ws-field">Saved report<select value={reportId} onChange={e=>setReportId(e.target.value)}>
        <option value="">Select a report</option>
        {reports.map(row => <option key={row.id} value={row.id}>{row.name} · {row.version} · {formatDate(row.createdAt)}</option>)}
      </select></label>
      <button type="button" className="ws-button" disabled={!report} onClick={()=>choose("report")}>Delete report</button>
    </fieldset>
    <div className={styles.actions}>
      <button type="button" className="ws-button" disabled={busy || !saved || Boolean(deleting)} onClick={()=>choose("workspace")}><Trash2 size={15}/> Delete workspace</button>
    </div>
    {deleting && <form onSubmit={event=>{ event.preventDefault(); void apply(deleting); }}>
      <p>{deleting === "workspace" ? "Permanently erase this workspace, its reports, reviews, shared snapshots, ratings, team access and integrations. This signs you out on all devices. Your external sign-in account stays active." :
        `Permanently delete ${report?.name} (${report?.version}), its reviews, comparisons, linked watches and public snapshot.`} This cannot be undone.</p>
      <label className="ws-field">Type DELETE to confirm<input autoComplete="off" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>
      <div className={styles.actions}><button type="button" disabled={busy} className="ws-button" onClick={()=>choose(null)}>Cancel</button>
        <button type="submit" disabled={busy || confirm !== "DELETE" || (deleting === "report" && !report)} className="ws-button ws-primary">Permanently delete {deleting}</button></div>
    </form>}
    <p role="status">{notice}</p>
  </section>;
}
