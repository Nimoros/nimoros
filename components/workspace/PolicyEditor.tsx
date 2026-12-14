"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Check, CircleAlert, Copy, Download, Plus, Save, ShieldCheck, Trash2, Upload } from "lucide-react";
import { httpMethods, operationRule } from "@/lib/evaluation";
import { operationLabels, type AccessOperation, type AllowedUse } from "@/lib/model";
import { reviewService, validatePolicy, type CredentialMapping, type Placement, type Policy, type PolicyChoice, type PolicyVersion, type Project } from "@/lib/review";
import { useProject, useProjectPolicy, useWorkspace } from "@/lib/use-review";
import { parsePolicy } from "@/lib/validation";
import { initialPolicy } from "@/lib/workspace";
import { inspectHref, MissingProject, PageHead, projectHref } from "./WorkspaceUI";
import styles from "./preferences.module.css";

const operations = Object.entries(operationLabels) as [AccessOperation, string][];
const operationGroups = {
  instruction_review: "Instructions",
  external_api: "Network and messaging", messaging: "Network and messaging",
  environment_read: "Local environment", filesystem_read: "Local environment", filesystem_write: "Local environment", process_execution: "Local environment",
  client_initialization: "Wallet and blockchain", wallet_access: "Wallet and blockchain", signature: "Wallet and blockchain", contract_read: "Wallet and blockchain",
  contract_write: "Wallet and blockchain", token_approval: "Wallet and blockchain", transaction: "Wallet and blockchain",
} satisfies Record<AccessOperation, string>;
const groupNames = [...new Set(Object.values(operationGroups))];
const placements: { id: Placement; label: string }[] = [
  { id: "authorization", label: "Authorization header" }, { id: "header", label: "Other headers" },
  { id: "query", label: "Query parameter" }, { id: "body", label: "Request body" },
];

const templates: { name: string; rules: Partial<Policy["operations"]> }[] = [
  { name: "Read-only review", rules: { filesystem_read: "allow", contract_read: "allow", transaction: "deny", signature: "deny", filesystem_write: "deny", process_execution: "deny" } },
  { name: "API integration", rules: { external_api: "allow", environment_read: "allow", transaction: "deny", signature: "deny", process_execution: "deny" } },
  { name: "Web3 observation", rules: { client_initialization: "allow", contract_read: "allow", transaction: "deny", signature: "deny", token_approval: "deny", contract_write: "deny" } },
  { name: "Trading agent review", rules: { external_api: "review", contract_read: "allow", transaction: "review", signature: "review", token_approval: "review", process_execution: "deny" } },
  { name: "Local automation", rules: { filesystem_read: "allow", filesystem_write: "review", process_execution: "review", transaction: "deny", external_api: "review" } },
  { name: "Custom policy", rules: {} },
];

function credentialUses(mapping: CredentialMapping): AllowedUse[] {
  return mapping.allowedUses ?? mapping.origins.flatMap(origin => mapping.placements.map(placement => ({ origin, placement })));
}

function withUses(mapping: CredentialMapping, allowedUses: AllowedUse[]): CredentialMapping {
  return { ...mapping, allowedUses, origins: [...new Set(allowedUses.map(use => use.origin))], placements: [...new Set(allowedUses.map(use => use.placement))] };
}

function saveFile(policy: Policy) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(policy, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = `nimoros-policy-v${policy.version}.json`; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PolicyForm({ initial, project, history, onSaved }: { initial: Policy; project: Project; history: PolicyVersion[]; onSaved: (policy: Policy) => void }) {
  const [edited, setEdited] = useState<Policy | null>(null);
  const draft = edited ?? initial;
  const stale = draft.version !== initial.version;
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft);
  function edit(next: Policy) { setEdited(next); setErrors([]); }
  function editMapping(index: number, change: Partial<CredentialMapping>) {
    edit({ ...draft, credentials: draft.credentials.map((mapping, i) => i === index ? { ...mapping, ...change } : mapping) });
  }
  function reviseUsage(index: number, useIndex: number, change: Partial<AllowedUse>) {
    const mapping = draft.credentials[index];
    const uses = credentialUses(mapping).map((use, pos) => pos === useIndex ? { ...use, ...change } : use);
    editMapping(index, withUses(mapping, uses));
  }
  function applyTemplate(name: string) {
    const template = templates.find(item => item.name === name);
    if (template) edit({ ...initialPolicy, name: template.name, version: initial.version,
      operations: { ...initialPolicy.operations, ...template.rules } });
  }
  async function importPolicy(file?: File) {
    if (!file) return;
    try {
      if (file.size > 512 * 1024) throw new Error("Choose a policy smaller than 512 KB.");
      edit({ ...parsePolicy(await file.text()), version: initial.version });
    } catch (error) { setErrors([error instanceof Error ? error.message : "The policy could not be imported."]); }
    finally { if (upload.current) upload.current.value = ""; }
  }
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || stale) return;
    const candidate = { ...draft, name: draft.name.trim(), credentials: draft.credentials.map(mapping => ({ ...mapping, reference: mapping.reference.trim(), origins: mapping.origins.map(origin => origin.trim()).filter(Boolean) })) };
    const issues = validatePolicy(candidate);
    if (issues.length) { setErrors(issues); return; }
    setSaving(true);
    try {
      const next = await reviewService.savePolicy(project.id, candidate);
      setEdited(null);
      onSaved(next);
    }
    catch (cause) { setErrors([cause instanceof Error ? cause.message : "The policy could not be saved."]); }
    finally { setSaving(false); }
  }
  return <form className="ws-policy-form" onSubmit={save} noValidate aria-busy={saving}>
    {stale && <div className="ws-notice" role="status"><CircleAlert size={17}/><div>A newer policy version was saved while you were editing. Your draft is still visible.<br/><button type="button" className="ws-inline-button" onClick={() => { setEdited(null); setErrors([]); }}>Discard draft and load v{initial.version}</button></div></div>}
    <fieldset className="ws-policy-fields" disabled={saving}>
    <section className="ws-panel ws-policy-section">
      <div className={styles.sectionTitle}><h2>Policy details</h2><span>Saved version {initial.version}</span></div>
      <label className="ws-field">Start from a template<select value="" onChange={event => applyTemplate(event.target.value)}>
        <option value="">Choose a policy template</option>{templates.map(item => <option key={item.name}>{item.name}</option>)}
      </select></label>
      <label className="ws-field">Policy name<input required value={draft.name} maxLength={100} onChange={event => edit({ ...draft, name: event.target.value })}/></label>
      <div className="ws-form-actions">
        <button className="ws-button" type="button" onClick={() => edit({ ...draft, name: draft.name.slice(0, 95) + " copy" })}><Copy size={15}/>Duplicate as draft</button>
        <button className="ws-button" type="button" onClick={() => upload.current?.click()}><Upload size={15}/>Import policy</button>
        <button className="ws-button" type="button" onClick={() => saveFile(initial)}><Download size={15}/>Export saved policy</button>
        <input ref={upload} type="file" aria-label="Import policy JSON" accept=".json,application/json" hidden onChange={event => void importPolicy(event.target.files?.[0])}/>
      </div>
    </section>
    <section className="ws-panel ws-policy-section"><div className="ws-policy-heading"><div><h2>Operation rules</h2><p>Choose which operations pass, need review, or count as violations in an inspection. The host application controls runtime access.</p></div></div>
      {groupNames.map(group => <fieldset className={styles.ruleGroup} key={group}>
        <legend>{group}</legend>
        {operations.filter(([id]) => operationGroups[id] === group).map(([id, label]) => <label key={id} className="ws-rule-row"><span><strong>{label}</strong></span><select value={operationRule(draft, id)} onChange={event => edit({ ...draft, operations: { ...draft.operations, [id]: event.target.value as PolicyChoice } })}>{id !== "instruction_review" && <option value="allow">Allow</option>}<option value="review">Require review</option><option value="deny">Deny</option></select></label>)}
        {group === operationGroups.external_api && <label className="ws-rule-row"><span><strong>Unresolved destinations</strong><small>Requests with an unknown destination.</small></span><select value={draft.unresolved} aria-label="Unresolved destinations" onChange={event => edit({ ...draft, unresolved: event.target.value as Policy["unresolved"] })}><option value="review">Require review</option><option value="deny">Deny</option></select></label>}
      </fieldset>)}
    </section>
    <section className="ws-panel ws-policy-section"><div className="ws-policy-heading"><div><h2>Credential mappings</h2><p>Choose which destinations can receive each credential and where it can appear in a request.</p></div></div>
      {draft.credentials.length === 0 && <p className="ws-inline-empty">No credential references are configured.</p>}
      {draft.credentials.map((mapping, index) => <fieldset className="ws-mapping" key={index}><legend>Credential {index + 1}</legend>
        <div className="ws-mapping-top"><label className="ws-field">Credential reference<input className="ws-code-input" value={mapping.reference} placeholder="MARKET_API_KEY" onChange={event => editMapping(index, { reference: event.target.value })}/></label><button className="ws-icon-button" aria-label={"Remove credential " + (index + 1)} type="button" onClick={() => edit({ ...draft, credentials: draft.credentials.filter((_, i) => i !== index) })}><Trash2 size={16}/></button></div>
        {credentialUses(mapping).map((use, position) => <div className="ws-allowed-use" key={position}>
          <label className="ws-field">Exact origin<input className="ws-code-input" value={use.origin} placeholder="https://api.market.example" onChange={event => reviseUsage(index, position, { origin: event.target.value })}/></label>
          <label className="ws-field">Method<select value={use.method ?? ""} onChange={event => reviseUsage(index, position, { method: event.target.value || undefined })}>
            <option value="">Any</option>{httpMethods.map(method => <option key={method}>{method}</option>)}</select></label>
          <label className="ws-field">Placement<select value={use.placement} onChange={event => reviseUsage(index, position, { placement: event.target.value as Placement, headerName: undefined })}>
            {placements.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          {(use.placement === "authorization" || use.placement === "header") && <label className="ws-field">Header name <small>Optional</small>
            <input value={use.headerName ?? ""} placeholder={use.placement === "authorization" ? "Authorization" : "X-API-Key"} onChange={event => reviseUsage(index, position, { headerName: event.target.value || undefined })}/></label>}
          <button type="button" className="ws-icon-button" aria-label={"Remove allowed use " + (position + 1)}
            onClick={() => editMapping(index, withUses(mapping, credentialUses(mapping).filter((_, slot) => slot !== position)))}><Trash2 size={16}/></button>
        </div>)}
        <button className="ws-button" type="button" onClick={() => editMapping(index, withUses(mapping, [...credentialUses(mapping), { origin: "", placement: "authorization" }]))}><Plus size={15}/>Add allowed use</button>
      </fieldset>)}
      <button className="ws-button" type="button" onClick={() => edit({ ...draft, credentials: [...draft.credentials, { reference: "", origins: [], placements: [] }] })}><Plus size={16}/>Add credential mapping</button>
    </section>
    </fieldset>
    {errors.length > 0 && <div className="ws-notice is-error" role="alert"><CircleAlert size={18}/><div><strong>Check your policy settings</strong><ul>{errors.map((error, i) => <li key={i}>{error}</li>)}</ul></div></div>}
    <div className="ws-policy-save"><span className={dirty ? "is-pending" : ""}>{dirty ? <CircleAlert size={15}/> : <Check size={15}/>}{dirty ? "Unsaved changes" : "All changes saved"}</span><button className="ws-button ws-primary" type="submit" disabled={!dirty || stale || saving}><Save size={16}/>{saving ? "Saving…" : "Save new policy version"}</button></div>
    {!!history.length && <section className="ws-panel ws-policy-section"><h2>Policy version history</h2>
      {history.map(({ policy, savedAt }) => <div className={`ws-rule-row ${styles.versionRow}`} key={policy.version}>
        <span><strong>{policy.name} · v{policy.version}</strong><small>{savedAt ? <time dateTime={savedAt}>{new Date(savedAt).toLocaleString("en")}</time> : "Recovered from workspace history"}</small></span>
        <button className="ws-button" type="button" onClick={() => edit({ ...policy, version: initial.version })}>Copy to draft</button>
        <button className="ws-icon-button" type="button" aria-label={"Export policy version " + policy.version} onClick={() => saveFile(policy)}><Download size={16}/></button>
      </div>)}
    </section>}
  </form>;
}

export default function PolicyEditor({ id }: { id: string }) {
  const project = useProject(id);
  const current = useProjectPolicy(id);
  const history = useWorkspace().workspace.policyHistory[id] ?? [];
  const [saved, setSaved] = useState<Policy | null>(null);
  if (!project?.repository) return <MissingProject />;
  return <>
    <PageHead title="Project policy" description={"Manage access rules for " + project.name + "."} back={{ href: projectHref(project.id), label: project.name }}/>
    {saved && <div className="ws-notice is-success" role="status"><ShieldCheck size={18}/><div><strong>{saved.name} v{saved.version} saved.</strong><div>The new version applies to future repository inspections.</div></div></div>}
    <div className={styles.column}><PolicyForm key={project.id} initial={current} project={project} history={history} onSaved={setSaved}/>
      <Link className="ws-text-link" href={inspectHref(project)}>Inspect with saved policy<ArrowRight size={15} aria-hidden="true"/></Link>
    </div>
  </>;
}
