"use client";

import { useState, useEffect } from "react";
import { KeyRound } from "lucide-react";
import { formatDate } from "./WorkspaceUI";
import styles from "./preferences.module.css";

type KeyList = { signedIn:boolean; keys:{id:string; created_at:string}[] };
async function request(revoke?: string) {
  const res = await fetch("/api/workspace/keys" + (revoke ? "?revoke="+encodeURIComponent(revoke) : ""),
    revoke === undefined ? {cache:"no-store"} : {method:"POST",headers:{"X-Nimoros-Action":"key"}});
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || "Could not update API keys.");
  return body;
}

export function DeveloperKeys() {
  const [data,setData] = useState<KeyList | null>(null);
  const [message,setMessage] = useState("");
  const [token,setToken] = useState("");
  const [busy,setBusy] = useState(false);
  useEffect(()=>{
    let active=true;
    request().then(result=>{if(active) setData(result);}).catch(()=>{if(active) setMessage("API keys unavailable.");});
    return ()=>{ active=false; };
  },[]);
  async function change(id="") {
    setBusy(true); setToken(""); setMessage("");
    try {
      const result = await request(id);
      setToken(result.token || "");
      setData(await request());
      if (id) setMessage("Key revoked.");
    } catch(e) { setMessage(e instanceof Error ? e.message : "Request failed."); }
    finally { setBusy(false); }
  }
  return <section className={`ws-panel ${styles.preferences} ${styles.viewer}`}>
    <h2>Directory API</h2>
    <p>Search public skills and ratings with <code>GET /api/v1/skills</code>. Use a bearer token and optional <code>q</code> and <code>page</code> parameters. Each workspace can make 60 requests per minute.</p>
    {data?.signedIn === false && <p>Sign in to manage API keys.</p>}
    {data?.signedIn && <>
      {data.keys.map(k=><div className={styles.actions} key={k.id}>
        <code>{k.id}</code><span>{formatDate(k.created_at)}</span>
        <button type="button" className="ws-button" disabled={busy} onClick={()=>change(k.id)}>Revoke key</button>
      </div>)}
      {token ? <div className={styles.actions}><label className="ws-field">Copy this key now. It is shown once.
        <input type="text" readOnly value={token} onFocus={e=>e.target.select()} autoComplete="off" spellCheck={false}/></label>
        <button className="ws-button" type="button" onClick={()=>setToken("")}>Done</button></div> :
        <div className={styles.actions}><button className="ws-button" type="button" disabled={busy || data.keys.length >= 3} onClick={()=>change()}><KeyRound size={16}/>Create API key</button></div>}
    </>}
    <p role="status">{message}</p>
  </section>;
}
