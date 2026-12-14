"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpDown, ArrowUpRight, CircleAlert, FileArchive, FileJson2, GitBranch, ListFilter, Search } from "lucide-react";
import type { Report } from "@/lib/model";
import { coverageLabel } from "@/lib/evaluation";
import { nextInspection, recentSkillRows, type SkillRisk } from "@/lib/recent-skills";
import { provenanceLabel } from "@/lib/report-summary";
import { formatDate, Pager, reportHref, versionLabel } from "./WorkspaceUI";
import styles from "./RecentSkills.module.css";

const risks = {
  high: { label: "High", tone: "is-danger" },
  medium: { label: "Medium", tone: "is-review" },
  low: { label: "Low", tone: "is-good" },
  info: { label: "Info", tone: "is-neutral" },
  none: { label: "No findings", tone: "is-neutral" },
  unknown: { label: "Unknown", tone: "is-neutral" },
} satisfies Record<SkillRisk, { label: string; tone: string }>;

const pageSize = 5;

function SkillRow({ report, risk, partial }: { report: Report; risk: SkillRisk; partial: boolean }) {
  const action = nextInspection(report);
  const badge = risks[risk];
  const Icon = report.provenance === "repository" ? GitBranch : report.provenance === "zip" ? FileArchive : FileJson2;
  const name = report.scope ? report.name + " / " + report.scope : report.name;
  const source = report.provenance === "repository" ? versionLabel(report.version) : provenanceLabel(report);
  const note = partial ? coverageLabel(report) : !report.policy ? "No policy" : "";
  return <div role="row" className={styles.row}>
    <div role="cell" className="ws-skill-cell">
      <span className="ws-skill-icon"><Icon size={16} aria-hidden="true" /></span>
      <div>
        <Link href={reportHref(report)}>{name}</Link>
        <small>{source}</small>
      </div>
    </div>
    <div role="cell" className={styles.risk}>
      <span className={"ws-status " + badge.tone}>{badge.label}</span>
      {note && <span className="ws-coverage-note"><CircleAlert size={12} aria-hidden="true" />{note}</span>}
    </div>
    <div role="cell" className={styles.findings}>
      {report.findings.length}<span>{report.findings.length === 1 ? " finding" : " findings"}</span>
    </div>
    <div role="cell" className={styles.date}>
      <time dateTime={report.createdAt} title={new Date(report.createdAt).toLocaleString("en")}>{formatDate(report.createdAt)}</time>
    </div>
    <div role="cell" className={styles.actions}>
      <Link className="ws-text-link" href={reportHref(report)} aria-label={"Review " + name}>Review</Link>
      <Link className="ws-button" href={action.href} aria-label={action.label + " for " + name}>{action.label}</Link>
    </div>
  </div>;
}

export default function RecentSkills({ reports }: { reports: readonly Report[] }) {
  const [query, setQuery] = useState("");
  const [risk, setRisk] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(0);
  const rows = useMemo(() => recentSkillRows(reports, query, risk, sort), [reports, query, risk, sort]);
  const current = Math.max(0, Math.min(page, Math.ceil(rows.length / pageSize) - 1));

  return <section className={"ws-panel " + styles.panel} id="recent-skills" aria-labelledby="recent-skills-title">
    <div className="ws-panel-title">
      <div>
        <h2 id="recent-skills-title">Recent skills</h2>
        <p>Risk reflects the highest finding severity in the latest report for each scope.</p>
      </div>
      <Link href="/app/reports" className="ws-text-link">All reports <ArrowUpRight size={14} aria-hidden="true" /></Link>
    </div>
    <div className={"ws-toolbar " + styles.controls}>
      <label className="ws-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label="Search skills" placeholder="Search skills or directories…" value={query}
          onChange={event => { setQuery(event.target.value); setPage(0); }} />
      </label>
      <label className="ws-filter">
        <ListFilter size={16} aria-hidden="true" />
        <select aria-label="Filter skills by risk" value={risk} onChange={event => { setRisk(event.target.value); setPage(0); }}>
          <option value="">All risks</option>
          {Object.entries(risks).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
        </select>
      </label>
      <label className="ws-filter">
        <ArrowUpDown size={15} aria-hidden="true" />
        <select aria-label="Sort skills" value={sort} onChange={event => { setSort(event.target.value); setPage(0); }}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="risk">Highest risk</option>
          <option value="name">Skill name</option>
        </select>
      </label>
    </div>
    {rows.length ? <div role="table" aria-labelledby="recent-skills-title">
      <div role="row" className={styles.head}>
        <span role="columnheader">Skill</span><span role="columnheader">Risk</span>
        <span role="columnheader">Findings</span><span role="columnheader">Last scan</span>
        <span role="columnheader">Actions</span>
      </div>
      {rows.slice(current * pageSize, (current + 1) * pageSize).map(row => <SkillRow {...row} key={row.report.id} />)}
    </div> : <div className="ws-empty">
      <p role="status">{query || risk ? "No skills match these filters." : "No skills inspected yet."}</p>
      {(query || risk) && <button className="ws-inline-button" type="button"
        onClick={() => { setQuery(""); setRisk(""); setPage(0); }}>Clear filters</button>}
    </div>}
    {rows.length > 0 && <Pager total={rows.length} page={current} pageSize={pageSize} onPage={setPage} />}
  </section>;
}
