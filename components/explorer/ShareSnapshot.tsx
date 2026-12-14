"use client";

import { useState, useSyncExternalStore } from "react";

const subscribeOrigin = () => () => {};
const browserOrigin = () => window.location.origin;
const serverOrigin = () => "";

export function ShareSnapshot({ id, site }: { id: string; site?: string }) {
  const fallback = useSyncExternalStore(subscribeOrigin, browserOrigin, serverOrigin);
  const origin = site || fallback;
  const [status,setStatus] = useState("");
  const url = origin + "/explore/" + encodeURIComponent(id);
  const badgePath = "/api/explore/" + encodeURIComponent(id) + "/badge";
  const markdown = "[![NIMOROS inspection](" + origin + badgePath + ")](" + url + ")";
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setStatus("Copied to clipboard."); }
    catch { setStatus("Select the field and copy it manually."); }
  }
  return <section className="xp-section"><h2>Share this snapshot</h2>
    <a className="xp-badge" href={url} aria-label="NIMOROS badge links to this public snapshot">
      {/* An embeddable, revocable badge must come directly from its no-store endpoint. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={badgePath} alt="NIMOROS public inspection badge"/>
    </a>
    {origin && <div className="xp-share"><label>Snapshot URL<input readOnly value={url} onFocus={event=>event.target.select()}/></label>
      <button type="button" className="xp-button" onClick={()=>void copy(url)}>Copy URL</button>
      <label>Markdown badge<input readOnly value={markdown} onFocus={event=>event.target.select()}/></label>
      <button type="button" className="xp-button" onClick={()=>void copy(markdown)}>Copy Markdown</button></div>}
    {status && <p role="status">{status}</p>}
  </section>;
}
