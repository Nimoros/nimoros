"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { GitHubBinding, GitHubIntegrationState } from "@/lib/github-app";
import styles from "./NotificationSettings.module.css";

type Code = { code: string; expiresAt: string };
type Change = (input: Record<string, unknown>) => Promise<void>;
async function github<T>(body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/github/integrations", { method: body ? "POST" : "GET", cache: "no-store", signal,
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "GitHub integration request failed.");
  return result;
}

function RepositorySettings({ binding, change }: { binding: GitHubBinding; change: Change }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void change({ action: "settings", id: binding.id, policyPath: form.get("policyPath"), scope: form.get("scope"),
      failOnReview: form.has("review"), failOnPartial: form.has("partial"), enabled: form.has("enabled") });
  }
  return <details className={styles.row}><summary>{binding.repository} · {binding.enabled ? "Enabled" : "Paused"}</summary>
    <form className={styles.form} onSubmit={submit}>
      <label className="ws-field">Policy file on the base revision<input name="policyPath" defaultValue={binding.policyPath} required maxLength={512} /></label>
      <label className="ws-field">Skill directory<input name="scope" defaultValue={binding.scope} placeholder="Repository root" maxLength={512} /></label>
      <label><input name="enabled" type="checkbox" defaultChecked={binding.enabled} /> Run pull request checks</label>
      <label><input name="review" type="checkbox" defaultChecked={binding.failOnReview} /> Fail the check when review is required</label>
      <label><input name="partial" type="checkbox" defaultChecked={binding.failOnPartial} /> Fail the check for incomplete coverage</label>
      <div className={styles.actions}><button className="ws-button ws-primary" type="submit">Save repository settings</button>
        <button className="ws-button" type="button" onClick={() => void change({ action: "disconnect", id: binding.id })}>Disconnect repository</button></div>
    </form></details>;
}

export default function GitHubAppSettings() {
  const [state, setState] = useState<GitHubIntegrationState>();
  const [code, setCode] = useState<Code>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, refresh] = useState(0);
  const locked = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    github<GitHubIntegrationState>(undefined, controller.signal).then(setState)
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load GitHub settings."); });
    return () => controller.abort();
  }, [version]);
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => setCode(undefined), Math.max(0, Date.parse(code.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [code]);
  async function change(data: Record<string, unknown>) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(""); setNotice("");
    try {
      if (data.action === "code") setCode(await github<Code>(data));
      else { await github(data); setNotice("Repository settings updated."); }
      setState(await github<GitHubIntegrationState>());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "GitHub integration failed."); }
    finally { locked.current = false; setBusy(false); }
  }
  return <section className={"ws-panel " + styles.panel} aria-label="GitHub App">
    <div className={styles.line}><h2>GitHub App</h2><button className="ws-button" disabled={busy} type="button" onClick={() => { setError(""); refresh(v => v + 1); }}>Refresh GitHub status</button></div>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {!state && !error && <p role="status">Loading GitHub settings…</p>}
    {state && <><p>Inspect pull requests against the policy from the base revision. To enforce a passing result before merging, select the NIMOROS check in your repository branch protection settings.</p>
    {!state.configured && <p>GitHub App credentials are missing. Configure the app ID, private key, webhook secret, and app slug on the server.</p>}
    {state.configured && <><div className={styles.actions}>{state.installUrl && <a className="ws-button" href={state.installUrl} rel="noreferrer" target="_blank">Install GitHub App</a>}
      <button className="ws-button" disabled={busy} onClick={() => void change({ action: "code" })}>Generate connection code</button></div>
      {code && <div role="status"><p>Give this single-use code to the NIMOROS server operator to bind the installation and repository to this workspace. Expires <time dateTime={code.expiresAt}>{new Date(code.expiresAt).toLocaleTimeString("en")}</time>.</p><code>{code.code}</code></div>}</>}
    {state.bindings.length ? <fieldset className={styles.controls} disabled={busy}><legend>Connected repositories</legend>{state.bindings.map(binding =>
      <RepositorySettings key={JSON.stringify(binding)} binding={binding} change={change} />)}</fieldset> : <p>No repositories connected.</p>}
    {state.checks.length > 0 && <div><h3>Recent pull request checks</h3>{state.checks.map(check => <div className={styles.row} key={check.id}>
      <strong>{check.repository} #{check.number}</strong><small>{check.outcome || check.status} · <code>{check.head.slice(0, 12)}</code> · <time dateTime={check.createdAt}>{new Date(check.createdAt).toLocaleString("en")}</time></small>
      {check.summary && <p>{check.summary}</p>}
      {check.checkUrl?.startsWith("https://github.com/") && <a href={check.checkUrl} rel="noreferrer" target="_blank">Open check on GitHub</a>}</div>)}</div>}</>}
  </section>;
}
