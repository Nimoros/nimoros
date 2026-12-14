"use client";

import Link from "next/link";
import { Github, LogOut, Mail, ShieldCheck, Users } from "lucide-react";
import { useEffect, useState } from "react";
import styles from "./account.module.css";

type Account =
  | { signedIn: true; separateGuest: boolean; expiresAt: string }
  | { signedIn: false; providers: null | { email: boolean; github: boolean } };

function announceChange() {
  try { localStorage.setItem("nimoros.session-change", crypto.randomUUID()); }
  catch { /* Sign-in still works if the browser disables local storage. */ }
}

export function WorkspaceAccount() {
  const [account, setAccount] = useState<Account>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/auth", { cache: "no-store", signal: controller.signal });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(data.error);
      setAccount(data);
      setError("");
      const url = new URL(window.location.href);
      const status = url.searchParams.get("account");
      if (status) {
        url.searchParams.delete("account");
        history.replaceState(history.state, "", url);
        if (status === "connected" && data.signedIn) announceChange();
        else if (status === "failed") setError("Sign-in could not finish. Start again and open the latest link in this browser.");
      }
    }
    load().catch(() => { if (!controller.signal.aborted) setError("Could not load your account. Try again."); });
    return () => controller.abort();
  }, [attempt]);

  async function submit(input: { action: "sign-in"; provider: "email" | "github"; email?: string } |
    { action: "sign-out"; everywhere: boolean }) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/auth", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, claim: input.action === "sign-in" }),
      });
      const result = await response.json();
      if (!response.ok) { setError(result.error || "Try again in a moment."); return; }
      if (input.action === "sign-out") {
        announceChange();
        window.location.reload();
      } else if (result.url) {
        window.location.assign(result.url);
      } else {
        setNotice("Check your inbox. Open the latest link in this browser within 15 minutes.");
      }
    } catch { setError("Could not reach the account service. Try again."); }
    finally { setBusy(false); }
  }

  return <section className={`ws-panel ${styles.panel}`} id="account" aria-labelledby="account-title" aria-busy={busy}>
    <h2 id="account-title">Workspace access</h2>
    {!account && !error && <p role="status">Checking your session…</p>}
    {account && (account.signedIn ? <>
      <strong className={styles.status}><ShieldCheck size={17} /> Account connected</strong>
      <p>Sign in again on any device to reopen your workspace. This session expires on {new Date(account.expiresAt).toLocaleDateString("en")}.</p>
      {account.separateGuest && <p>Your separate guest workspace is still on this browser. Sign out to return to it.</p>}
      <div className={styles.row}>
        <Link className="ws-button ws-primary" href="/app/team"><Users size={16} /> Team access</Link>
        <button type="button" className="ws-button" disabled={busy} onClick={() => submit({ action: "sign-out", everywhere: false })}>
          <LogOut size={16} /> Sign out
        </button>
        <button type="button" className="ws-button" disabled={busy} onClick={() => submit({ action: "sign-out", everywhere: true })}>
          Sign out on all devices
        </button>
      </div>
    </> : <>
      <p>Guest access depends on this browser. Clearing its cookies can permanently disconnect you from your saved reports.</p>
      {account.providers?.github || account.providers?.email ? <>
        <p>Your first sign-in links this workspace to your account. If you already have a workspace, signing in opens it and keeps these guest reports separate.</p>
        {account.providers.github && <div className={styles.row}>
          <button type="button" className="ws-button ws-primary" disabled={busy} onClick={() => submit({ action: "sign-in", provider: "github" })}>
            <Github size={16} /> Continue with GitHub
          </button>
        </div>}
        {account.providers.email && <form className={styles.row} onSubmit={event => {
          event.preventDefault();
          void submit({ action: "sign-in", provider: "email", email: String(new FormData(event.currentTarget).get("email")) });
        }}>
          <label className="ws-field">Email address
            <input type="email" required name="email" maxLength={254} autoComplete="email" placeholder="you@example.com" />
          </label>
          <button type="submit" className="ws-button" disabled={busy}><Mail size={16} /> Email a sign-in link</button>
        </form>}
      </> : <p>Account sign-in is unavailable on this site. Export important reports as JSON to keep a copy.</p>}
    </>)}
    {notice && <p role="status">{notice}</p>}
    {error && <div className="ws-notice" role="alert">{error}
      {!account && <button className="ws-button" type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button>}
    </div>}
  </section>;
}
