"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import s from "./reports.module.css";
import styles from "./PublicSharing.module.css";

type Preview = { token: string; expiresAt: string; snapshot: unknown };

async function publication<T>(query: string, data?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/publications" + query, {
    method: data ? "POST" : "GET", cache: "no-store", signal,
    ...(data && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Publication request failed.");
  return body;
}

export function PublicSharing({ reportId }: { reportId: string }) {
  const [id, setId] = useState<string | null>();
  const [preview, setPreview] = useState<Preview>();
  const [consent, setConsent] = useState(false);
  const [withdraw, setWithdraw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [version, reload] = useState(0);
  const locked = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    publication<{ id: string | null }>("?reportId=" + encodeURIComponent(reportId), undefined, controller.signal)
      .then(reply => setId(reply.id)).catch(cause => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load publication status.");
      });
    return () => controller.abort();
  }, [reportId, version]);
  useEffect(() => {
    if (!preview) return;
    const timer = setTimeout(() => {
      setPreview(undefined); setConsent(false); setNotice("The preview expired. Request a new preview to publish.");
    }, Math.max(0, Date.parse(preview.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [preview]);
  async function change(action: "preview" | "publish" | "withdraw") {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(""); setNotice("");
    try {
      if (action === "preview") {
        setConsent(false); setPreview(await publication<Preview>("", { action, reportId }));
      } else if (action === "publish" && preview && consent) {
        const result = await publication<{ id: string }>("", { action, token: preview.token });
        setPreview(undefined); setConsent(false); setId(result.id); setNotice("Snapshot published.");
      } else if (action === "withdraw" && id && withdraw) {
        await publication("", { action, id }); setId(null); setWithdraw(false); setNotice("Snapshot withdrawn.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this publication.");
      if (action === "publish") { setPreview(undefined); setConsent(false); }
      reload(value => value + 1);
    } finally { locked.current = false; setBusy(false); }
  }
  return <section className={s.panel} aria-label="Public sharing">
    <div className={s.panelHead}><h2>Public sharing</h2></div>
    <div className={styles.body}>
      {id === undefined && !error && <p role="status">Checking publication status…</p>}
      {id === undefined && error && <button className={s.button} onClick={() => { setError(""); reload(value => value + 1); }}>Retry publication status</button>}
      {id === null && !preview && <><p>Preview the fields that anonymous visitors would see for this commit.</p>
        <button type="button" className={s.button} disabled={busy} onClick={() => void change("preview")}>{busy ? "Preparing preview…" : "Preview public snapshot"}</button></>}
      {preview && <><h3>Public snapshot preview</h3>
        <p>This snapshot remains public even if the repository becomes private. Withdraw it here or delete the report in Settings. Guest access depends on this browser’s cookie.</p>
        <pre tabIndex={0} aria-label="Fields to publish">{JSON.stringify(preview.snapshot, null, 2)}</pre>
        <label><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} /> I have reviewed these fields and want to publish them in the public explorer.</label>
        <div className={s.actions}><button type="button" className={s.primary} disabled={busy || !consent} onClick={() => void change("publish")}>Confirm publication</button>
        <button type="button" className={s.button} disabled={busy} onClick={() => { setPreview(undefined); setConsent(false); }}>Cancel preview</button></div></>}
      {id && <><Link href={"/explore/" + encodeURIComponent(id)} prefetch={false}>Open public snapshot</Link>
        {withdraw ? <><p>Withdrawing removes the snapshot from the explorer and disables its badge. Anyone who already copied the data keeps their copy.</p>
          <div className={s.actions}><button type="button" className={s.primary} disabled={busy} onClick={() => void change("withdraw")}>Confirm withdrawal</button>
          <button type="button" className={s.button} disabled={busy} onClick={() => setWithdraw(false)}>Keep published</button></div></> :
          <button type="button" className={s.button} onClick={() => setWithdraw(true)}>Withdraw snapshot</button>}</>}
      {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    </div>
  </section>;
}
