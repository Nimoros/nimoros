"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, ArrowRight, Braces, CircleAlert, CircleCheck, FileCode2, FolderClosed, GitCompareArrows, Globe2, KeyRound, Minus, Plus, Save, Shield, SquarePen, Terminal, Wallet } from "lucide-react";
import { compareReports, hasPartialCoverage, reviewService } from "@/lib/review";
import type { Difference, Finding, Report } from "@/lib/model";
import { useReportResource, useReports, useWorkspace } from "@/lib/use-review";
import { comparableReports } from "@/lib/workspace";
import { MissingReport, operationLabel } from "./ReportPanels";
import s from "./reports.module.css";

function labelOrigin(value: string) {
  try { return new URL(value).host; } catch { return value; }
}

const differenceGroups = [
  ["destinations", "Destinations", Globe2],
  ["endpoints", "Endpoint shapes", Globe2],
  ["credentialUses", "Credential uses", KeyRound],
  ["operations", "Operations", Braces],
  ["filesystem", "Filesystem", FolderClosed],
  ["processes", "External processes", Terminal],
  ["web3", "Web3 operations", Wallet],
  ["capabilityAssessments", "Declared vs. detected", FileCode2],
  ["declarations", "Author declarations", FileCode2],
  ["dependencies", "Dependency metadata", Braces],
  ["coverage", "Coverage", FileCode2],
] as const;

function VersionPane({ report, change, side }: { report: Report; change: Difference; side: "before" | "after" }) {
  const origins = Array.from(new Set(report.findings.flatMap(item => item.destination ? [item.destination] : [])));
  const declarations = report.declaration?.map(operationLabel).join(", ") || (report.declaration ? "No declared operations" : "Unavailable");
  return <div className={s.versionPane}>
    <div className={s.versionHeading}><span className={s.kicker}><GitCompareArrows size={13} />{side}</span><span>{report.version}</span></div>
    <h3>{report.name}</h3>
    <div className={s.versionDeclaration}><FileCode2 size={15} /><span>Declaration</span><code>{declarations}</code></div>
    <ul className={s.originList}>{origins.map(origin => {
      const label = side === "before" && change.removed.includes(origin) ? "Removed" : side === "after" && change.added.includes(origin) ? "Added" : change.changed.includes(origin) ? "Changed" : "";
      const Icon = label === "Added" ? Plus : label === "Removed" ? Minus : label === "Changed" ? SquarePen : Globe2;
      return <li key={origin} className={label ? s.changedOrigin : undefined}>
        <Icon size={14} /><span>{labelOrigin(origin)}</span>{label && <small>{label}</small>}
      </li>;
    })}{!origins.length && <li>No resolved origins</li>}</ul>
  </div>;
}

function VersionComparison({ before, after, destinations }: { before: Report; after: Report; destinations: Difference }) {
  return <details className={s.snapshotDetails}>
    <summary>Compare snapshot details</summary>
    <div className={s.versionGrid}>
      <VersionPane report={before} change={destinations} side="before" />
      <VersionPane report={after} change={destinations} side="after" />
    </div>
  </details>;
}

function DifferenceGroup({ name, diff, icon }: { name: string; diff: Difference; icon: React.ReactNode }) {
  const labels = { added: "Added", removed: "Removed", changed: "Changed" };
  const changes = (Object.keys(labels) as (keyof Difference)[]).flatMap(key => diff[key].map(item => ({ key, item })));
  return <div className={s.diffRow}><h3>{icon}{name}</h3>
    <div>{changes.map(({ key, item }, i) => <div key={i} className={s.diffItem}><span>{labels[key]}</span><code>{item}</code></div>)}</div>
  </div>;
}

function semanticKey(finding: Finding) {
  return finding.fingerprint ?? JSON.stringify([finding.operation, finding.file, finding.credential, finding.destination, finding.placement]);
}

function evidenceChanges(before: Report, after: Report) {
  function unmatched(left: Report, right: Report) {
    const budget = new Map<string, number>();
    for (const finding of right.findings) {
      const key = JSON.stringify([semanticKey(finding), finding.code]);
      budget.set(key, (budget.get(key) ?? 0) + 1);
    }
    return left.findings.filter(finding => {
      const key = JSON.stringify([semanticKey(finding), finding.code]);
      const available = budget.get(key) ?? 0;
      if (available) { budget.set(key, available - 1); return false; }
      return true;
    });
  }
  return { removed: unmatched(before, after), added: unmatched(after, before) };
}

function SourceDiff({ before, after }: { before: Report; after: Report }) {
  const { added, removed } = evidenceChanges(before, after);
  return <section className={s.panel}>
    <div className={s.panelHead}><div><span className={s.kicker}><FileCode2 size={14}/>Source evidence</span><h2>Redacted evidence diff</h2></div></div>
    {added.length + removed.length === 0 ? <p className={s.panelDescription}>No redacted evidence changes in the selected snapshots.</p> :
      <div className={s.sourceDiff}>{[[before, removed, "Removed"], [after, added, "Added"]].map(([report, list, label]) => (
        <div key={label as string}>
          <h3>{label as string}</h3>
          {(list as Finding[]).slice(0, 20).map(finding => <div key={finding.id} data-change={label}>
            <Link href={`/app/reports/${(report as Report).id}?tab=evidence&finding=${encodeURIComponent(finding.id)}`}>{finding.file}:{finding.line}</Link>
            <pre><code>{finding.code}</code></pre>
          </div>)}
          {(list as Finding[]).length > 20 && <p>Showing 20 of {(list as Finding[]).length} entries.</p>}
        </div>
      ))}</div>}
  </section>;
}

function ComparisonView({ report, options }: { report: Report; options: Report[] }) {
  const { workspace } = useWorkspace();
  const index = options.findIndex(item => item.id === report.id);
  const requested = useSearchParams().get("before");
  const baseline = options.find(item => item.id !== report.id && item.id === requested);
  const [beforeId, setBeforeId] = useState(baseline?.id ?? options[Math.max(0, index - 1)]?.id ?? report.id);
  const [afterId, setAfterId] = useState(!baseline && index === 0 && options.length > 1 ? options[1].id : report.id);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const left = useReportResource(beforeId === report.id ? "" : beforeId);
  const right = useReportResource(afterId === report.id ? "" : afterId);
  if (left.loading || right.loading) return <p role="status">Loading comparison evidence…</p>;
  if (left.error || right.error) return <div className={s.empty} role="alert">
    <p>{left.error || right.error}</p><button type="button" className={s.button}
      onClick={left.error ? left.retry : right.retry}>Try again</button>
  </div>;
  if (beforeId !== report.id && !left.report) return <MissingReport id={beforeId}/>;
  if (afterId !== report.id && !right.report) return <MissingReport id={afterId}/>;
  const before = left.report ?? report;
  const after = right.report ?? report;
  const diff = compareReports(before, after);
  const changedGroups = differenceGroups.filter(([key]) => diff[key].added.length || diff[key].removed.length || diff[key].changed.length);
  const unchangedGroups = differenceGroups.filter(group => !changedGroups.includes(group));
  const persisted = [before, after].every(item => workspace.reports.some(stored => stored.id === item.id));
  const saved = workspace.comparisons.some(item => item.beforeId === before.id && item.afterId === after.id);
  const samePolicy = workspace.policies[report.projectId]?.version;
  function choose(id: string, side: "before" | "after") {
    setMessage("");
    if (side === "before") {
      if (id === afterId) setAfterId(beforeId);
      setBeforeId(id);
    } else {
      if (id === beforeId) setBeforeId(afterId);
      setAfterId(id);
    }
  }
  async function save() {
    setSaving(true); setMessage("");
    try { await reviewService.saveComparison(before.id, after.id); setMessage("Comparison saved."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Failed to save comparison."); }
    finally { setSaving(false); }
  }
  function rescan(item: Report) {
    return "/app/inspect?" + new URLSearchParams({ repository: item.source, ref: item.revision ?? "",
      scope: item.scope ?? "", policy: samePolicy?.toString() ?? "" });
  }
  function versionPicker(side: "before" | "after") {
    return <label>{side === "before" ? "Base snapshot" : "Compare snapshot"}
      <select aria-label={side === "before" ? "Base snapshot" : "Compare snapshot"} value={side === "before" ? beforeId : afterId} onChange={e => choose(e.target.value, side)}>
        {options.map(item => <option key={item.id} value={item.id}>{item.version}{item.policy && ` · Policy v${item.policy.version}`}</option>)}
      </select></label>;
  }
  return <div className={s.page}>
    <header className={s.reportHead}>
      <Link href={`/app/reports/${report.id}`} className={s.back}><ArrowLeft size={14} />Report detail</Link>
      <div className={s.pageHeader}><div><span className={s.kicker}><GitCompareArrows size={15} /> Version comparison</span><h1>{report.name}</h1><p>Inspect access changes between two review snapshots.</p></div>
        {report.provenance === "repository" && <Link className={s.button} href={`/app/projects/${report.projectId}/policy`}><Shield size={15} />Edit project policy</Link>}
      </div>
    </header>
    {options.length < 2 ? <div className={s.empty}><GitCompareArrows size={24} /><h2>One snapshot available</h2><p>A comparison needs two reports for the same skill and source.</p>
      <Link className={s.button} href="/app/reports">Back to reports <ArrowRight size={15} /></Link></div> : <>
      <div className={s.selectVersions}>{versionPicker("before")}<GitCompareArrows size={20} />{versionPicker("after")}</div>
      <div className={diff.configurationChanges.length ? s.configWarning : s.configMatch}>
        {diff.configurationChanges.length ? <CircleAlert size={19} /> : <CircleCheck size={19} />}
        <div><strong>{diff.configurationChanges.length ? "Analysis configuration differs" : "Matching analysis configuration"}</strong>
          {diff.configurationChanges.length ? <><p>These settings can affect the comparison.</p><ul>{diff.configurationChanges.map(item => <li key={item}>{item}</li>)}</ul></> : <p>Both snapshots use the same engine, ruleset, and project policy.</p>}</div>
      </div>
      {(hasPartialCoverage(before) || hasPartialCoverage(after)) && <div className={s.configWarning}><CircleAlert size={18}/><p>At least one snapshot has partial coverage. Check the coverage differences before interpreting changes.</p></div>}
      {diff.configurationChanges.length > 0 && [before, after].every(item => item.provenance === "repository" && item.revision) &&
        <div className={s.actions}><Link className={s.button} href={rescan(before)}>Reinspect base with current policy</Link>
          <Link className={s.button} href={rescan(after)}>Reinspect comparison with current policy</Link></div>}
      <section className={s.panel}><div className={s.panelHead}><h2>Observed changes</h2></div>
        {changedGroups.length ? <div className={s.differences}>
          {changedGroups.map(([key, name, Icon]) => <DifferenceGroup key={key} name={name} diff={diff[key]} icon={<Icon size={16}/>} />)}
        </div> : <p className={s.panelDescription}>No changes were observed in the compared categories.</p>}
        {unchangedGroups.length > 0 && <details className={s.unchangedGroups}>
          <summary>Unchanged categories ({unchangedGroups.length})</summary>
          <p>{unchangedGroups.map(([, label]) => label).join(", ")}</p>
        </details>}
      </section>
      <Link className={s.button} href={"/app/analyst?" + new URLSearchParams({ report: after.id, before: before.id })}>Explain comparison</Link>
      <VersionComparison before={before} after={after} destinations={diff.destinations} />
      <SourceDiff before={before} after={after}/>
      {persisted && <div className={s.actions}><button type="button" className={s.button} disabled={saving || saved} onClick={() => void save()}>
        <Save size={15}/>{saved ? "Comparison saved" : saving ? "Saving…" : "Save comparison"}</button>{message && <p role="status">{message}</p>}</div>}
      <Link className={s.back} href={`/app/reports/${after.id}?tab=evidence`}>Inspect evidence in {after.version} <ArrowRight size={14} /></Link>
    </>}
  </div>;
}

export function ComparisonDetail({ id }: { id: string }) {
  const { report, loading, error, retry } = useReportResource(id);
  const reports = useReports();
  if (loading) return <p role="status">Loading comparison evidence…</p>;
  if (error) return <div className={s.empty} role="alert"><p>{error}</p><button className={s.button} type="button" onClick={retry}>Try again</button></div>;
  if (!report) return <MissingReport id={id} />;
  const options = reports.filter(item => comparableReports(item, report)).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return <ComparisonView key={report.id} report={report} options={options} />;
}
