"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Copy, UserPlus } from "lucide-react";
import { operationLabels } from "@/lib/model";
import type { TeamAccess, TeamDetail, TeamReports } from "@/lib/server/team";
import { formatDate, PageHead } from "./WorkspaceUI";
import styles from "./account.module.css";

async function request<T>(payload?: object, search = ""): Promise<T> {
  const response = await fetch("/api/team" + search, {
    cache: "no-store", method: payload ? "POST" : "GET",
    ...(payload && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || "Could not open this team.");
  return json;
}

const panel = `ws-panel ${styles.panel}`;
const roles = <><option value="viewer">Viewer</option><option value="editor">Editor</option></>;

export function TeamAccessPage() {
  const [access, setAccess] = useState<TeamAccess>();
  const [invite, setInvite] = useState<{code: string; expiresAt: string}>();
  const [shared, setShared] = useState<{id: string; reports: TeamReports; detail?: TeamDetail}>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  useEffect(() => {
    let current = true;
    request<TeamAccess>().then(value => { if (current) setAccess(value); })
      .catch(error => { if (current) setFailure(error.message); });
    return () => { current = false; };
  }, []);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setFailure("");
    try { await work(); }
    catch (error) { setFailure(error instanceof Error ? error.message : "Try again."); }
    finally { setBusy(false); }
  }
  function change(input: Record<string, unknown>, success: string, form?: HTMLFormElement) {
    void run(async () => {
      const result = await request<{ code: string; expiresAt: string }>(input);
      if (input.action === "invite") setInvite(result);
      if (input.action === "cancel") setInvite(undefined);
      form?.reset();
      setShared(undefined);
      setAccess(await request<TeamAccess>());
      setMessage(success);
    });
  }
  function open(id: string, page = 1) {
    void run(async () => {
      const reports = await request<TeamReports>(undefined, "?" + new URLSearchParams({ id, page: String(page) }));
      setShared({ id, reports });
    });
  }
  function detail(report: string, review?: object) {
    if (!shared) return;
    void run(async () => {
      if (review) await request({ action: "review", review: { id: shared.id, reportId: report, ...review } });
      const detail = await request<TeamDetail>(undefined, "?" + new URLSearchParams({ id: shared.id, report }));
      setShared({ ...shared, detail });
      if (review) setMessage("Finding review saved.");
    });
  }

  return <>
    <PageHead title="Team access" description="Invite reviewers to your GitHub inspections or join a teammate’s workspace."
      back={{ href: "/app/settings#account", label: "Workspace access" }} />
    <div className={styles.stack} aria-busy={busy}>
      {failure && <div className="ws-notice is-error" role="alert">{failure}
        {!access && <Link className="ws-text-link" href="/app/settings#account">Workspace access</Link>}
      </div>}
      {message && <p className="ws-notice is-success" role="status">{message}</p>}
      {!access && !failure && <p role="status">Checking team access…</p>}
      {access && <>
        <div className={styles.columns}>
          <form className={panel} onSubmit={event => {
            event.preventDefault();
            const form = event.currentTarget, fields = new FormData(form);
            change({ action: "invite", label: fields.get("label"), role: fields.get("role"), confirm: true }, "Invitation created.", form);
          }}>
            <h2>Invite a teammate</h2>
            <p>Viewers see file locations, outcomes and finding reviews. Editors can also change finding reviews. Only you can approve a report.</p>
            <div className={styles.row}>
              <label className="ws-field">Teammate label<input name="label" placeholder="Design review team" required maxLength={60} /></label>
              <label className="ws-field">Role<select name="role">{roles}</select></label>
            </div>
            <label className={styles.consent}><input required type="checkbox" />Share current and future GitHub inspections from this workspace with the person who redeems this code.</label>
            <div><button className="ws-button ws-primary" disabled={busy}><UserPlus size={16} /> Create invitation</button></div>
            {invite && <div className={styles.card}>
              <p>Send this single-use code privately. It expires at {new Date(invite.expiresAt).toLocaleTimeString("en")}.</p>
              <code>{invite.code}</code>
              <div className={styles.row}>
                <button type="button" className="ws-button" onClick={() => run(async () => {
                  await navigator.clipboard.writeText(invite.code);
                  setMessage("Invitation code copied.");
                })}><Copy size={15} /> Copy code</button>
                <button className="ws-button" type="button" onClick={() => setInvite(undefined)}>Hide code</button>
              </div>
            </div>}
            {access.pending > 0 && <button className="ws-inline-button" type="button" disabled={busy}
              onClick={() => change({ action: "cancel" }, "All pending invitations cancelled.")}>Cancel all pending invitations ({access.pending})</button>}
          </form>
          <form className={panel} onSubmit={event => {
            event.preventDefault();
            const form = event.currentTarget;
            change({ action: "join", code: String(new FormData(form).get("code")).trim(), confirm: true }, "Team joined.", form);
          }}>
            <h2>Join a team</h2>
            <p>Accept a code from someone you trust. Joining gives you access to shared inspections and keeps your own workspace private.</p>
            <label className="ws-field">Invitation code<input required name="code" autoComplete="off" spellCheck={false} maxLength={64} /></label>
            <div><button className="ws-button" disabled={busy}>Accept invitation <ArrowRight size={16} /></button></div>
          </form>
        </div>
        <section className={panel}>
          <h2>Your reviewers</h2>
          {!access.members.length && <p>No one has joined your workspace.</p>}
          {access.members.map(member => <div className={styles.item} key={member.id}>
            <strong>{member.label}</strong>
            <label className="ws-field">Role<select value={member.role} disabled={busy}
              onChange={event => change({ action: "role", id: member.id, role: event.target.value }, "Role updated.")}>{roles}</select></label>
            <button className="ws-button" disabled={busy} onClick={() => change({ action: "remove", id: member.id }, "Access removed.")}>Remove</button>
          </div>)}
        </section>
        {!!access.joined.length && <section className={panel}>
          <h2>Shared with you</h2>
          {access.joined.map(member => <div key={member.id} className={styles.item}>
            <strong>{member.label} · {member.role}</strong>
            <button className="ws-button" disabled={busy} onClick={() => open(member.id)}>View inspections</button>
            <button className="ws-button" disabled={busy} onClick={() => change({ action: "leave", id: member.id }, "You left this team.")}>Leave</button>
          </div>)}
        </section>}
        {shared && <section className={panel}>
          <h2>{access.joined.find(member => member.id === shared.id)?.label} · GitHub inspections</h2>
          {shared.detail ? <>
            <button className="ws-inline-button" disabled={busy} onClick={() => open(shared.id, shared.reports.page)}><ArrowLeft size={15} /> All inspections</button>
            <strong>{shared.detail.report.repository} · {shared.detail.report.revision?.slice(0, 12)}</strong>
            <p>{shared.detail.report.files} files analyzed · {shared.detail.report.partial ? "Partial coverage" : "Evaluated scope covered"}</p>
            {!shared.detail.findings.length && <p>No findings recorded in this inspection.</p>}
            {shared.detail.findings.map(finding => <div className={styles.card} key={finding.id}>
              <strong>{operationLabels[finding.operation]} · {finding.status}</strong>
              <code>{finding.file}:{finding.line}</code>
              {finding.review && <p>{finding.review.actor} · {finding.review.action} · {finding.review.reason}</p>}
              {shared.detail?.role === "editor" && <details>
                <summary>Review finding</summary>
                <form onSubmit={event => {
                  event.preventDefault();
                  const fields = new FormData(event.currentTarget);
                  detail(shared.detail!.report.id, { findingId: finding.id, action: fields.get("decision"), reason: fields.get("reason") });
                }}>
                  <label className="ws-field">Decision<select name="decision">
                    <option value="changes-requested">Request changes</option><option value="deferred">Defer</option><option value="acknowledged">Acknowledge</option>
                  </select></label>
                  <label className="ws-field">Reason<textarea name="reason" required maxLength={4000} /></label>
                  <button className="ws-button" disabled={busy}>Save finding review</button>
                </form>
              </details>}
            </div>)}
          </> : <>
            {!shared.reports.items.length && <p>No GitHub inspections on this page.</p>}
            {shared.reports.items.map(report => <div className={styles.item} key={report.id}>
              <div><strong>{report.repository} · {report.revision?.slice(0, 12)}</strong>
                <p>{report.scope && report.scope + " · "}{formatDate(report.createdAt)} · {report.findings} findings</p></div>
              <button className="ws-button" disabled={busy} onClick={() => detail(report.id)}>Open findings</button>
            </div>)}
            <div className={styles.row}>
              {shared.reports.page > 1 && <button className="ws-button" disabled={busy} onClick={() => open(shared.id, shared.reports.page - 1)}>Previous page</button>}
              {shared.reports.more && <button className="ws-button" disabled={busy} onClick={() => open(shared.id, shared.reports.page + 1)}>Next page</button>}
            </div>
          </>}
        </section>}
      </>}
    </div>
  </>;
}
