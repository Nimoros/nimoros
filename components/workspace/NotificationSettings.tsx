"use client";

import { useEffect, useState, type FormEvent } from "react";
import { channelKinds, channelLabels, type ChannelKind, type NotificationSettings } from "@/lib/notifications";
import styles from "./NotificationSettings.module.css";

const fields: Record<ChannelKind, { name: string; label: string; type: string }[]> = {
  telegram: [{ name: "token", label: "Bot token", type: "password" }, { name: "chat", label: "Chat ID or channel username", type: "text" }],
  discord: [{ name: "url", label: "Discord webhook URL", type: "password" }],
  email: [{ name: "key", label: "Resend API key", type: "password" }, { name: "from", label: "Verified sender email", type: "email" }, { name: "to", label: "Recipient email", type: "email" }],
  webhook: [{ name: "url", label: "Public HTTPS endpoint", type: "url" }, { name: "secret", label: "Signing secret (32–256 characters)", type: "password" }],
};

async function request(body?: object, signal?: AbortSignal): Promise<NotificationSettings> {
  const result = await fetch("/api/integrations", {
    method: body ? "POST" : "GET", cache: "no-store", signal,
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await result.json();
  if (!result.ok) throw new Error(data.error || "Could not load notification settings.");
  return data;
}

export default function NotificationSettingsPanel() {
  const [state, setState] = useState<NotificationSettings | null>(null);
  const [active, setActive] = useState<ChannelKind | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request(undefined, controller.signal).then(setState).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Check your connection and try again.");
    });
    return () => controller.abort();
  }, [reload]);
  async function change(body: object, notice: string) {
    setBusy(true); setError(""); setMessage("");
    try { setState(await request(body)); setMessage(notice); setActive(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save changes."); }
    finally { setBusy(false); }
  }
  function configure(event: FormEvent<HTMLFormElement>, channel: ChannelKind) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const config = Object.fromEntries(fields[channel].map(f => [f.name, data.get(f.name)]));
    void change({ action: "configure", channel, config, confirm: data.get("consent") === "on" }, channelLabels[channel] + " enabled for future alerts.");
  }
  return <div className={styles.stack}>
    {error && <div role="alert">{error} <button type="button" className="ws-button" onClick={() => { setError(""); setReload(n => n + 1); }}>Retry loading</button></div>}
    {message && <p role="status">{message}</p>}
    <section className={"ws-panel " + styles.panel}><h2>Notification channels</h2>
      <p>In-app alerts appear in Alerts. Enable an external destination to receive an alert category when a new event is recorded.</p>
      {!state && !error && <p role="status">Loading channels…</p>}
      {state && !state.storageReady && <p>External channel setup requires the server administrator to set <code>NIMOROS_NOTIFICATION_KEY</code>.</p>}
      {state && channelKinds.map(kind => {
        const configured = state.channels.find(c => c.kind === kind);
        return <div className={styles.row} key={kind}>
          <div className={styles.line}><div><strong>{channelLabels[kind]}</strong><small>{configured?.enabled ? "Enabled" : configured ? "Disconnected" : "Not configured"}</small></div>
            <div className={styles.actions}>
              {state.storageReady && <button type="button" className="ws-button" disabled={busy} aria-expanded={active === kind}
                onClick={() => { setActive(active === kind ? null : kind); setError(""); }}>{active === kind ? "Close" : configured?.enabled ? "Replace settings" : "Configure"}</button>}
              {configured?.enabled && <button type="button" className="ws-button" disabled={busy} onClick={() => void change({ action: "disconnect", channel: kind }, channelLabels[kind] + " disconnected. Pending deliveries cancelled.")}>Disconnect</button>}
            </div></div>
          {kind === "email" && configured?.enabled && <div className={styles.digest}>
            <div><strong>Weekly security summary</strong>
              <small>Send counts of saved reports, new alerts and failed inspections to the configured email every seven days.</small>
              {state.nextDigestAt && <small>Next summary on <time dateTime={state.nextDigestAt}>{new Date(state.nextDigestAt).toLocaleString("en")}</time></small>}
            </div>
            <button type="button" className="ws-button" disabled={busy || (!state.storageReady && !state.nextDigestAt)}
              onClick={() => void change({ action: "weekly", enabled: !state.nextDigestAt, confirm: true },
                state.nextDigestAt ? "Weekly email summaries disabled." : "Weekly email summaries enabled.")}>
              {state.nextDigestAt ? "Disable weekly summary" : "Enable weekly summary"}
            </button>
          </div>}
          {active === kind && <form onSubmit={e => configure(e, kind)} className={styles.form}>
            {fields[kind].map(f => <label key={f.name} className="ws-field">{f.label}<input name={f.name} type={f.type} required autoComplete="off" maxLength={f.name === "url" ? 2048 : 512}/></label>)}
            {kind === "email" && state.nextDigestAt && <small>Replacing email settings turns off weekly summaries. You can enable them again after saving.</small>}
            <label><input name="consent" type="checkbox" required/> Send future alert categories to this destination.</label>
            <button className="ws-button ws-primary" type="submit" disabled={busy}>Save and enable</button>
          </form>}
        </div>;
      })}
    </section>
    <section className={"ws-panel " + styles.panel}><div className={styles.line}><h2>Delivery history</h2><button className="ws-button" type="button" disabled={busy} onClick={() => setReload(x => x + 1)}>Refresh</button></div>
      {state && !state.deliveries.length && <p>No external deliveries recorded.</p>}
      {state?.deliveries.map(d => <div className={styles.line} key={d.id}>
        <div><strong>{d.weekly ? "Weekly email summary" : channelLabels[d.channel]} · {d.status}</strong><small>{new Date(d.updatedAt).toLocaleString("en")} · {d.attempts} attempts{d.detail && " · " + d.detail}</small></div>
        {d.canRetry &&
          <button type="button" className="ws-button" disabled={busy} onClick={() => void change({ action: "retry", id: d.id }, "Delivery queued for retry.")}>Retry delivery</button>}
      </div>)}
    </section>
  </div>;
}
