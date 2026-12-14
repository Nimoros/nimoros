"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { InventoryState } from "@/lib/installed/inventory";
import { useWorkspace } from "@/lib/use-review";
import { groupedPaths, workspaceAccessPaths, type AccessField, type AccessPath, type SnapshotKind } from "@/lib/workspace-graph";
import { PageHead, Pager } from "./WorkspaceUI";
import styles from "./WorkspaceAccessMap.module.css";

const labels = { skill: "Skill", credential: "Credential", request: "Request or operation", placement: "Placement", destination: "Destination", project: "Project" };
const kinds: SnapshotKind[] = ["Installed", "Reviewed", "Upstream", "Saved"];
type Selection = { field: AccessField; value: string };

function PathGraph({ paths, selected, select }: { paths: AccessPath[]; selected: Selection | null; select: (next: Selection | null) => void }) {
  const { columns, edges } = groupedPaths(paths);
  const pitch = 196, width = 160, rowHeight = 44;
  const y = (row: number) => 38 + rowHeight * row;
  function choose(field: AccessField, value: string) {
    select(selected?.field === field && selected.value === value ? null : { field, value });
  }
  return <div className={styles.diagram} role="region" aria-label="Scrollable workspace access graph" tabIndex={0}>
    <svg width={pitch * columns.length - 20} height={62 + Math.max(...columns.map(column => column.labels.length)) * rowHeight}
      role="group" aria-label="Access paths on this page">
      {edges.map(({ column, from, to }) => {
        const start = 8 + column * pitch + width;
        const end = 8 + (column + 1) * pitch;
        const mid = (start + end) / 2, a = y(from) + 15, b = y(to) + 15;
        return <path key={[column, from, to].join("-")} d={`M ${start} ${a} C ${mid} ${a}, ${mid} ${b}, ${end} ${b}`} className={styles.edge}/>;
      })}
      {columns.map(({ field, labels: values }, col) => <g key={field} transform={`translate(${8 + col * pitch},0)`}>
        <text className={styles.column} x={1} y={22}>{labels[field]}</text>
        {values.map((value, row) => <g key={value} transform={`translate(0,${y(row)})`} role="button" tabIndex={0}
          className={styles.node} aria-label={labels[field] + " " + value} aria-pressed={selected?.field === field && selected.value === value}
          onClick={() => choose(field, value)} onKeyDown={event => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(field, value); }
          }}>
          <title>{value}</title><rect width={width} height="30" rx="3"/>
          <text x={8} y={19}>{value.length > 21 ? value.slice(0, 20) + "…" : value}</text>
        </g>)}
      </g>)}
    </svg>
  </div>;
}

export default function WorkspaceAccessMap() {
  const { workspace } = useWorkspace();
  const [inventory, setInventory] = useState<InventoryState | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [searchField, setSearchField] = useState<"skill" | "credential" | "destination" | "project">("credential");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [group, setGroup] = useState<"project" | "device">("project");
  const [selected, setSelected] = useState<Selection | null>(null);
  const [page, setPage] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/installed", { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(result => { if (!controller.signal.aborted) setInventory(result); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [attempt]);
  const all = useMemo(() => workspaceAccessPaths(workspace, inventory), [workspace, inventory]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return all.filter(row => (!kind || row.kinds.some(value => value === kind)) && row[searchField].toLowerCase().includes(needle))
      .sort((a, b) => a[group].localeCompare(b[group]));
  }, [all, group, kind, query, searchField]);
  const size = workspace.settings.pageSize;
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1));
  const rows = filtered.slice(current * size, (current + 1) * size);
  const evidence = selected ? rows.filter(row => row[selected.field] === selected.value) : rows;
  function reset() { setPage(0); setSelected(null); }
  return <><PageHead title="Access map" description="Trace credentials and operations across saved skill snapshots and installed copies."/>
    <section className={"ws-panel " + styles.panel}>
      <div className={styles.filters}>
        <label className="ws-field">Search by<select value={searchField} onChange={event => { setSearchField(event.target.value as typeof searchField); setQuery(""); reset(); }}>
          {(["credential", "skill", "project", "destination"] as const).map(key => <option key={key} value={key}>{labels[key]}</option>)}
        </select></label>
        <label className="ws-field">{labels[searchField]} contains<input type="search" value={query} onChange={event => { setQuery(event.target.value); reset(); }}/></label>
        <label className="ws-field">Snapshot<select value={kind} onChange={event => { setKind(event.target.value); reset(); }}>
          <option value="">All snapshots</option>{kinds.map(item => <option key={item}>{item}</option>)}</select></label>
        <label className="ws-field">Group by<select value={group} onChange={event => { setGroup(event.target.value as typeof group); reset(); }}>
          <option value="project">Project</option><option value="device">Device</option></select></label>
      </div>
      {error ? <p role="alert">Installed observations could not be loaded. <button type="button" className="ws-text-link"
        onClick={() => { setError(false); setAttempt(value => value + 1); }}>Retry</button></p> : !inventory && <p role="status">Loading installed observations…</p>}
      {rows.length ? <>
        <PathGraph paths={rows} selected={selected} select={setSelected}/>
        <div className={styles.tableHeading}><h2>Source evidence</h2>{selected && <button className="ws-text-link" type="button" onClick={() => setSelected(null)}>Clear graph selection</button>}</div>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Access evidence table">
          <table><caption className={styles.sr}>Evidence for the access paths on this page</caption>
            <thead><tr>{[group === "project" ? "Project" : "Device", "Skill and snapshot", "Credential", "Request and placement", "Destination", "Source location"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{evidence.map(row => <tr key={row.id}>
              <td>{row[group]}</td><td>{row.skill}<small>{row.kinds.join(" / ")} · {row.version}</small><time dateTime={row.observedAt}>{new Date(row.observedAt).toLocaleDateString("en")}</time></td>
              <td>{row.credential}</td><td>{row.request}{row.placement !== "—" && <small>{row.placement}</small>}</td><td>{row.destination}</td>
              <td><Link href={row.href} className="ws-text-link">{row.file}:{row.line}</Link></td>
            </tr>)}</tbody>
          </table>
        </div>
        <Pager total={filtered.length} pageSize={size} page={current} onPage={next => { setSelected(null); setPage(next); }}/>
      </> : inventory && <p>{all.length ? "No access paths match these filters." : <>Save an <Link className="ws-text-link" href="/app/inspect">inspection report</Link> or add an <Link className="ws-text-link" href="/app/installed">installed inventory</Link> to see access paths.</>}</p>}
    </section></>;
}
