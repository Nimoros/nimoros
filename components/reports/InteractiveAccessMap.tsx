"use client";

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CircleAlert, CircleCheck, CircleDashed, CircleDot, CircleHelp, Expand, Focus, List, Maximize, Minimize, Minus, Plus, RotateCcw, Route, ShieldAlert, Workflow } from "lucide-react";
import { buildAccessGraph, graphColumns } from "@/lib/access-graph";
import { operationLabels, type Report } from "@/lib/model";
import { EvidencePanel, EvidenceSheet, originLabel, ResultTag } from "./ReportPanels";
import { ReportTable } from "./ReportTable";
import s from "./reports.module.css";
import "./access-map.css";

const nodeWidth = 168;
const nodeHeight = 46;
const pitch = 212;
const pageSize = 8;
const toneInfo = {
  identified: { label: "Identified", Icon: CircleDot },
  unresolved: { label: "Unresolved", Icon: CircleHelp },
  match: { label: "Within policy", Icon: CircleCheck },
  review: { label: "Review required", Icon: CircleAlert },
  violation: { label: "Policy violation", Icon: ShieldAlert },
  unconfigured: { label: "Policy unconfigured", Icon: CircleDashed },
};

function activation(event: KeyboardEvent, select: () => void) {
  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(); }
}

export function InteractiveAccessMap({ report }: { report: Report }) {
  const [filter, setFilter] = useState("all");
  const [group, setGroup] = useState("file");
  const [view, setView] = useState<"graph" | "table">("graph");
  const [expanded, setExpanded] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [zoom, setZoom] = useState(0.9);
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState("");
  const surface = useRef<HTMLDivElement>(null);
  const inlineEvidence = useRef<HTMLDivElement>(null);
  const fullscreenDialog = useRef<HTMLDialogElement>(null);
  const evidenceDialog = useRef<HTMLDialogElement>(null);
  const dragging = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const markerId = "arrow-" + useId().replace(/[^\w-]/g, "");
  const visible = report.findings.filter(item => filter === "all" || (filter === "unresolved" ? item.operation === "external_api" && !item.destination : item.status === filter));
  const sorted = [...visible].sort((a, b) => group === "operation"
    ? a.operation.localeCompare(b.operation) || a.file.localeCompare(b.file) || a.line - b.line
    : a.file.localeCompare(b.file) || a.line - b.line);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const activePage = Math.min(page, pages - 1);
  const findings = sorted.slice(activePage * pageSize, (activePage + 1) * pageSize);
  const graph = buildAccessGraph(report, findings, expanded);
  const columns = graphColumns.map(kind => ({ kind, nodes: graph.nodes.filter(node => node.kind === kind) })).filter(column => column.nodes.length);
  const width = Math.max(320, columns.length * pitch);
  const height = Math.max(240, 88 + Math.max(1, ...columns.map(column => column.nodes.length)) * 63);
  const coordinates = new Map(columns.flatMap(({ nodes }, column) => nodes.map((node, row) => [
    node.id, { x: 21 + column * pitch, y: 52 + (row + 0.5) * (height - 76) / nodes.length - nodeHeight / 2, node },
  ] as const)));
  const current = findings.find(item => item.id === chosen) ?? findings[0];
  const highlighted = new Set(selection ?? (current ? [current.id] : []));
  const pressed = (ids: string[]) => ids.some(id => highlighted.has(id));

  function select(ids: string[]) {
    setSelection(ids);
    setChosen(current && ids.includes(current.id) ? current.id : ids[0]);
    if (inlineEvidence.current && !inlineEvidence.current.getClientRects().length && !evidenceDialog.current?.open) evidenceDialog.current?.showModal();
  }
  function resetSelection() { setSelection(null); setChosen(""); }
  function panStart(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0 || (event.target as Element).closest('[role="button"]') || !surface.current) return;
    dragging.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: surface.current.scrollLeft, top: surface.current.scrollTop };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function panMove(event: PointerEvent<HTMLDivElement>) {
    if (dragging.current?.id !== event.pointerId || !surface.current) return;
    surface.current.scrollLeft = dragging.current.left + dragging.current.x - event.clientX;
    surface.current.scrollTop = dragging.current.top + dragging.current.y - event.clientY;
  }
  function fit() {
    if (!surface.current) return;
    setZoom(Math.min(1, surface.current.clientWidth / width));
    surface.current.scrollTo(0, 0);
  }
  function toggleFull() {
    if (fullscreen) fullscreenDialog.current?.close();
    else { fullscreenDialog.current?.showModal(); setFullscreen(true); }
  }

  const connectedEvidence = current && selection && selection.length > 1 && <label className="access-map-selected">Connected evidence
    <select value={current.id} onChange={event => setChosen(event.target.value)}>
      {findings.filter(item => selection.includes(item.id)).map(item => <option value={item.id} key={item.id}>{item.file}:{item.line} · {item.api ?? operationLabels[item.operation]}</option>)}
    </select>
  </label>;
  const content = <section className="access-map" aria-label="Interactive access map">
    <header className="access-map-head">
      <h2><Route size={18}/>Access map</h2>
      <div className="access-map-switch">
        <button type="button" aria-pressed={view === "graph"} onClick={() => setView("graph")}><Workflow size={15}/>Graph</button>
        <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}><List size={15}/>Table</button>
        <button type="button" onClick={toggleFull} aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}>{fullscreen ? <Minimize size={16}/> : <Maximize size={16}/>}</button>
      </div>
    </header>
    <div className="access-map-filters">
      <label>Risk<select value={filter} onChange={event => { setFilter(event.target.value); setPage(0); resetSelection(); }}>
        <option value="all">All findings</option><option value="violation">Policy violation</option><option value="review">Requires review</option>
        <option value="match">Within policy</option><option value="unconfigured">Policy unconfigured</option><option value="unresolved">Unknown destination</option>
      </select></label>
      <label>Group paths<select value={group} onChange={event => { setGroup(event.target.value); setPage(0); resetSelection(); }}>
        <option value="file">By source file</option><option value="operation">By operation</option>
      </select></label>
      {view === "graph" && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}><Expand size={15}/>{expanded ? "Collapse details" : "Expand details"}</button>}
    </div>
    {current ? <>
      <div className="access-map-body">
        <div className="access-map-visual">
          {view === "graph" ? <>
            <div className="access-map-zoom" aria-label="Graph zoom">
              <button type="button" aria-label="Zoom out" disabled={zoom <= 0.4} onClick={() => setZoom(Math.max(0.4, zoom - 0.15))}><Minus size={16}/></button>
              <output>{Math.round(zoom * 100)}%</output>
              <button type="button" aria-label="Zoom in" disabled={zoom >= 1.8} onClick={() => setZoom(Math.min(1.8, zoom + 0.15))}><Plus size={16}/></button>
              <button type="button" onClick={fit}><Focus size={15}/>Fit</button>
              <button type="button" onClick={() => { setZoom(0.9); surface.current?.scrollTo(0, 0); resetSelection(); }}><RotateCcw size={14}/>Reset</button>
            </div>
            <div className="access-map-scroll" ref={surface} role="region" aria-label="Scrollable access graph" tabIndex={0}
              onPointerDown={panStart} onPointerMove={panMove} onLostPointerCapture={() => { dragging.current = null; }}>
              <svg width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} aria-label="Source access paths">
                <defs><marker id={markerId} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 8 4 L 0 8 Z" fill="context-stroke"/></marker></defs>
                {columns.map(({ kind }, index) => <text className="access-map-column" x={21 + index * pitch} y={26} key={kind}>{kind}</text>)}
                {graph.edges.map(edge => {
                  const start = coordinates.get(edge.from), end = coordinates.get(edge.to);
                  if (!start || !end) return null;
                  const x = start.x + nodeWidth, y = start.y + nodeHeight / 2, endY = end.y + nodeHeight / 2;
                  const mid = (x + end.x) / 2;
                  const d = `M${x} ${y} C${mid} ${y} ${mid} ${endY} ${end.x - 2} ${endY}`;
                  return <g className="access-map-edge" role="button" tabIndex={0} key={edge.id}
                    aria-label={start.node.label + " to " + end.node.label} aria-pressed={pressed(edge.findings)} onClick={() => select(edge.findings)}
                    onKeyDown={event => activation(event, () => select(edge.findings))}>
                    <path d={d} className="access-map-edge-hit"/><path d={d} className="access-map-edge-line" markerEnd={`url(#${markerId})`}/>
                  </g>;
                })}
                {[...coordinates.values()].map(({ x, y, node }) => {
                  const { label, Icon } = toneInfo[node.tone];
                  return <g className="access-map-node" data-tone={node.tone} key={node.id}
                    transform={`translate(${x} ${y})`} role="button" tabIndex={0} aria-label={node.kind + " " + node.label + " · " + label}
                    aria-pressed={pressed(node.findings)} onClick={() => select(node.findings)} onKeyDown={event => activation(event, () => select(node.findings))}>
                    <title>{node.label} · {label}</title>
                    <rect width={nodeWidth} height={nodeHeight} rx={5}/>
                    <Icon x={6} y={17} size={12} aria-hidden="true" />
                    <text x={22} y={28}>{node.label.length > 21 ? node.label.slice(0, 20) + "…" : node.label}</text>
                  </g>;
                })}
              </svg>
            </div>
          </> : <div className="access-map-table"><ReportTable label="Access paths" headings={["Source", "Operation", "Credential", "Destination", "Policy"]}
            rows={findings.map(item => ({ id: item.id, selected: highlighted.has(item.id), cells: [
              <button key="source" type="button" aria-pressed={item.id === current.id} onClick={() => select([item.id])}>{item.file}:{item.line}</button>,
              operationLabels[item.operation], item.credential ?? "—", item.destination ?? originLabel(item), <ResultTag key="policy" status={item.status}/>,
            ] }))}/>
          </div>}
          <div className="access-map-pagination"><span>{activePage * pageSize + 1}–{activePage * pageSize + findings.length} of {sorted.length} paths</span>
            <button type="button" disabled={activePage === 0} onClick={() => { setPage(activePage - 1); resetSelection(); }}>Previous</button>
            <button type="button" disabled={activePage + 1 >= pages} onClick={() => { setPage(activePage + 1); resetSelection(); }}>Next</button>
          </div>
        </div>
        <div className="access-map-evidence" ref={inlineEvidence}>
          {connectedEvidence}
          <EvidencePanel report={report} finding={current}/>
        </div>
      </div>
      <div className="access-map-legend" aria-label="Map status legend">
        {Object.entries(toneInfo).map(([tone, { label, Icon }]) => <span data-tone={tone} key={tone}><Icon size={13} aria-hidden="true" />{label}</span>)}
      </div>
      <EvidenceSheet dialog={evidenceDialog} report={report} finding={current} kind="evidence">{connectedEvidence}</EvidenceSheet>
    </> : <div className={s.empty}><Route size={24}/><h3>No matching access paths</h3><p>Change the risk filter or open the coverage details.</p></div>}
  </section>;
  return <>{!fullscreen && content}<dialog className="access-map-full" aria-label="Fullscreen access map" ref={fullscreenDialog} onClose={() => setFullscreen(false)}>{fullscreen && content}</dialog></>;
}
