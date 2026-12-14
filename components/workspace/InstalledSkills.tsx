"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { inventoryLimit, parseInventory, type InstalledSkill, type Inventory, type InventoryState } from "@/lib/installed/inventory";
import { operationLabels } from "@/lib/model";
import { useWorkspace } from "@/lib/use-review";
import { PageHead, Pager } from "./WorkspaceUI";
import { UpstreamStatus } from "./Monitoring";
import styles from "./InstalledSkills.module.css";

type Row = { key: string; deviceId: string; skill: InstalledSkill };
const integrityLabels = { matches: "Matches approval", modified: "Modified", missing: "Missing", unverified: "Unverified" };
const coverageLabels = { complete: "Complete within supported checks", partial: "Partial", failed: "Failed", unknown: "Unknown" };
const originLabel = (id: string) => id === "import" ? "File import" : "Device " + id.slice(-8);
const formatTime = (time: string) => new Date(time).toLocaleString("en");
const message = (error: unknown) => error instanceof Error ? error.message : "Could not load inventory. Try again.";

async function request(body?: object, signal?: AbortSignal) {
  const response = await fetch("/api/installed", {
    method: body ? "POST" : "GET", cache: "no-store", signal,
    ...(body && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Inventory request failed.");
  return result;
}

function SkillDetail({ row, paired, evidenceIndex }: { row: Row; paired: boolean; evidenceIndex: number | null }) {
  const target = useRef<HTMLLIElement>(null);
  useEffect(() => { if (evidenceIndex !== null) target.current?.focus(); }, [evidenceIndex]);
  const { skill, deviceId } = row;
  const { workspace } = useWorkspace();
  const exactReport = workspace.reports.find(item => item.id === skill.reportId);
  const report = exactReport ?? (skill.reportId && workspace.reports.find(item => item.importedFrom?.reportId === skill.reportId));
  const watchedReport = paired && exactReport?.provenance === "repository" && exactReport.manifestDigest &&
    (skill.integrity !== "matches" || skill.digest === exactReport.manifestDigest) ? exactReport : undefined;
  const evidence = skill.findings || [];
  return <section className={styles.detail} aria-label={skill.name + " details"}>
    <h3>{skill.name}</h3>
    <dl>
      <div><dt>Installed integrity</dt><dd>{integrityLabels[skill.integrity]} · {originLabel(deviceId)}</dd></div>
      <div><dt>Policy result</dt><dd>{skill.policyResult && !["unknown", "unconfigured", "not-evaluated"].includes(skill.policyResult) ? skill.policyResult : "Not evaluated"}</dd></div>
      <div><dt>Analysis coverage</dt><dd>{coverageLabels[skill.coverage]}</dd></div>
      <div><dt>Upstream version</dt><dd>{watchedReport ?
        <><UpstreamStatus key={watchedReport.id} report={watchedReport}/><small>Compared with reviewed commit {watchedReport.revision?.slice(0, 12)}</small></> :
        "Unknown"}</dd></div>
      <div><dt>Source</dt><dd>{skill.source || "Unknown"}{skill.sourceConfidence === "lock-reference" && " (lockfile reference)"}</dd></div>
      <div><dt>Directory</dt><dd>{skill.directory || "Unknown"}</dd></div>
      <div><dt>SHA-256</dt><dd><code>{skill.digest || "Unavailable"}</code></dd></div>
      <div><dt>Last observed</dt><dd><time dateTime={skill.observedAt}>{formatTime(skill.observedAt)}</time></dd></div>
      {skill.analyzedAt && <div><dt>Last inspection</dt><dd><time dateTime={skill.analyzedAt}>{formatTime(skill.analyzedAt)}</time></dd></div>}
      {skill.externalLock && <div><dt>External lock consistency</dt><dd>{skill.externalLock}</dd></div>}
    </dl>
    {!!skill.issues?.length && <p>Inspection limits · {skill.issues.join(", ")}</p>}
    <h4>Static evidence</h4>
    {evidence.length ? <ul>{evidence.map((item, index) => <li key={index} tabIndex={index === evidenceIndex ? -1 : undefined}
      ref={index === evidenceIndex ? target : undefined}>{operationLabels[item.operation]} · <code>{item.file}:{item.line}</code>
      {[item.credential, item.method, item.destination, item.placement].filter(Boolean).length > 0 &&
        <small>{[item.credential, item.method, item.destination, item.placement].filter(Boolean).join(" · ")}</small>}</li>)}</ul>
      : <p>No evidence locations included in this inventory.</p>}
    {report && <Link className="ws-text-link" href={"/app/reports/" + encodeURIComponent(report.id)}>Open inspection report</Link>}
    <h4>File changes since approval</h4>
    {skill.changes ? ["added", "changed", "removed"].map(key => {
      const paths = skill.changes![key as keyof NonNullable<InstalledSkill["changes"]>];
      return <details key={key}><summary>{key[0].toUpperCase() + key.slice(1)} ({paths.length})</summary><ul>{paths.map(file => <li key={file}><code>{file}</code></li>)}</ul></details>;
    }) : <p>File comparison unavailable.</p>}
  </section>;
}

function InventoryTable({ state }: { state: InventoryState }) {
  const { workspace } = useWorkspace();
  const [search, setSearch] = useState("");
  const [integrity, setIntegrity] = useState("");
  const [scope, setScope] = useState("");
  const [group, setGroup] = useState(false);
  const params = useSearchParams();
  const linked = params.get("device") && params.get("skill") ? params.get("device") + ":" + params.get("skill") : "";
  const index = params.get("evidence");
  const linkedObserved = params.get("observed");
  const evidenceIndex = index && /^\d{1,3}$/.test(index) ? Number(index) : null;
  const [selected, setSelected] = useState(linked);
  const [page, setPage] = useState(0);
  const allRows: Row[] = state.observations.flatMap(({ deviceId, inventory }) => inventory.skills.map(skill => ({ key: deviceId + ":" + skill.id, deviceId, skill })));
  const counts = new Map<string, number>();
  for (const { skill } of allRows) if (skill.digest) counts.set(skill.digest, (counts.get(skill.digest) || 0) + 1);
  const rows = allRows.filter(({ skill, deviceId }) => (!integrity || integrity === skill.integrity) && (!scope || scope === skill.scope)
    && [skill.name, skill.source, originLabel(deviceId), ...skill.agents].join(" ").toLowerCase().includes(search.toLowerCase()));
  if (group) rows.sort((a, b) => {
    const score = (row: Row) => row.skill.digest ? counts.get(row.skill.digest) || 0 : 0;
    return score(b) - score(a) || (a.skill.digest || "").localeCompare(b.skill.digest || "") || a.key.localeCompare(b.key);
  });
  const size = workspace.settings.pageSize;
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
  const active = rows.find(row => row.key === selected);
  return <section className={"ws-panel " + styles.panel}>
    <h2>Installed skills</h2>
    <div className={styles.controls}>
      <label className="ws-field">Search<input type="search" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} /></label>
      <label className="ws-field">Integrity<select value={integrity} onChange={e => { setIntegrity(e.target.value); setPage(0); }}>
        <option value="">All results</option>{Object.entries(integrityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="ws-field">Scope<select value={scope} onChange={e => { setScope(e.target.value); setPage(0); }}><option value="">All scopes</option>
        <option value="project">Project</option><option value="global">Global</option><option value="explicit">Explicit directory</option></select></label>
      <label><input type="checkbox" checked={group} onChange={e => { setGroup(e.target.checked); setPage(0); }} /> Group identical copies</label>
    </div>
    {rows.length > 0 ? <div className={styles.scroll} role="region" aria-label="Installed skills table" tabIndex={0}><table><thead><tr>
      <th>Skill</th><th>Agent / scope</th><th>Integrity</th><th>Last local observation</th>
    </tr></thead><tbody>{rows.slice(current * size, (current + 1) * size).map(row => <tr key={row.key}>
      <td><button type="button" className="ws-text-link" aria-expanded={active?.key === row.key} onClick={() => setSelected(active?.key === row.key ? "" : row.key)}>{row.skill.name}</button>
        <small>{originLabel(row.deviceId)}{row.skill.digest && (counts.get(row.skill.digest) || 0) > 1 && " · " + counts.get(row.skill.digest) + " identical copies"}</small></td>
      <td>{row.skill.agents.join(", ") || "Unknown"}<small>{row.skill.scope}</small></td>
      <td>{integrityLabels[row.skill.integrity]}</td><td><time dateTime={row.skill.observedAt}>{formatTime(row.skill.observedAt)}</time></td>
    </tr>)}</tbody></table></div> : <p>{allRows.length ? "No matching skills." : "Scan a skill directory locally, then preview its inventory file below."}</p>}
    <Pager page={current} pageSize={size} total={rows.length} onPage={setPage}/>
    {active && selected === linked && linkedObserved && linkedObserved !== active.skill.observedAt &&
      <p role="status">A newer observation replaced the linked evidence. The detail below shows the latest inventory.</p>}
    {active && <SkillDetail row={active} paired={state.devices.some(device => device.id === active.deviceId && !device.revokedAt)}
      evidenceIndex={selected === linked && linkedObserved === active.skill.observedAt ? evidenceIndex : null}/>}
    {state.observations.filter(row => row.inventory.issues?.length).map(row => <p key={row.deviceId}>{originLabel(row.deviceId)} · Inventory limits · {row.inventory.issues!.join(", ")}</p>)}
  </section>;
}

export default function InstalledSkills() {
  const params = useSearchParams();
  const selection = ["device", "skill", "observed", "evidence"].map(key => params.get(key));
  const [state, setState] = useState<InventoryState | null>(null);
  const [preview, setPreview] = useState<Inventory | null>(null);
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string } | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const fileField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    request(undefined, controller.signal).then(setState).catch(cause => { if (!controller.signal.aborted) setError(message(cause)); });
    return () => controller.abort();
  }, [refresh]);
  async function change(body: object, done: (data: { code: string; expiresAt: string }) => void) {
    setBusy(true); setSuccess(""); setError("");
    try { done(await request(body)); setRefresh(value => value + 1); }
    catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  async function openFile(file?: File) {
    setPreview(null); setSuccess(""); setError("");
    if (!file) return;
    try {
      if (file.size > inventoryLimit) throw new Error("Choose an inventory file up to 2 MiB.");
      setPreview(parseInventory(JSON.parse(await file.text())));
    } catch (cause) { setError(cause instanceof SyntaxError ? "Choose a valid inventory JSON export." : message(cause)); }
  }
  return <><PageHead title="Installed skills" description="Review local observations saved to this workspace."/>
    {error && <div role="alert" className={styles.notice}>{error} <button type="button" className="ws-button" onClick={() => { setError(""); setRefresh(value => value + 1); }}>Reload inventory</button></div>}
    {success && <p role="status" className={styles.notice}>{success}</p>}
    {state ? <InventoryTable key={JSON.stringify(selection)} state={state}/> : !error && <p role="status">Loading inventory…</p>}
    <section className={"ws-panel " + styles.panel}><h2>Import local inventory</h2>
      <p>Run this command on the computer that holds your skills. Open the exported file here to preview its fields.</p>
      <pre>npm run --silent nimoros -- scan --path ./skills --json &gt; inventory.json</pre>
      <label className="ws-field">Inventory JSON<input ref={fileField} type="file" accept=".json,application/json" disabled={busy} onChange={event => void openFile(event.target.files?.[0])}/></label>
      {preview && <div className={styles.detail}><h3>Inventory preview</h3>
        <p>{preview.skills.length} skills · {formatTime(preview.observedAt)}. Saving replaces the previous file import. Imported integrity claims appear as Unverified.</p>
        <details><summary>View fields to save</summary><pre>{JSON.stringify(preview, null, 2)}</pre></details>
        <div className="ws-form-actions"><button className="ws-button ws-primary" type="button" disabled={busy} onClick={() => void change({ action: "import", inventory: preview }, () => {
          setPreview(null); if (fileField.current) fileField.current.value = ""; setSuccess("Inventory saved.");
        })}>Save inventory</button><button className="ws-button" type="button" disabled={busy} onClick={() => { setPreview(null); if (fileField.current) fileField.current.value = ""; }}>Discard preview</button></div>
      </div>}
    </section>
    <section className={"ws-panel " + styles.panel}><h2>Paired devices</h2><p>A paired CLI can send an inventory when you confirm a sync. The table shows the latest local observation for each device.</p>
      <button className="ws-button" type="button" disabled={busy} onClick={() => void change({ action: "pair" }, setPairing)}>Create pairing code</button>
      {pairing && <div className={styles.detail}><p>Single-use code · expires {formatTime(pairing.expiresAt)}</p>
        <pre>npm run nimoros -- pair --url {window.location.origin} --code {pairing.code}</pre>
        <p>Preview with <code>npm run nimoros -- sync --file inventory.json</code>. Add <code>--confirm</code> to send.</p></div>}
      {state?.devices.map(item => <div className={styles.device} key={item.id}><div><strong>{originLabel(item.id)}</strong><small>
        {item.revokedAt ? "Disconnected " + formatTime(item.revokedAt) : item.lastSync ? "Last sync " + formatTime(item.lastSync) : "Waiting for first sync"}</small></div>
        {!item.revokedAt && <button className="ws-button" type="button" disabled={busy} onClick={() => void change({ action: "revoke", deviceId: item.id }, () => setSuccess("Device disconnected."))}>Disconnect</button>}</div>)}
    </section></>;
}
