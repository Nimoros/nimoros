"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronRight, CircleAlert, Files, FolderClosed, GitCompareArrows, ListFilter, Plus, Search, ShieldAlert } from "lucide-react";
import { hasPartialCoverage, policyResult, reviewService, type Finding, type Project, type Report } from "@/lib/review";
import { accessChangeQueue, reviewClosed, severityOf, workspaceSummary } from "@/lib/report-summary";
import { useProjects, useProject, useProjectPolicy, useWorkspace } from "@/lib/use-review";
import { isDemoReport } from "@/lib/workspace";
import { ActivityRows } from "./WorkspaceSettings";
import InspectionActivity from "./InspectionActivity";
import FirstInspection from "./FirstInspection";
import ProjectBaselines from "./ProjectBaselines";
import { InspectAction, MissingProject, PageHead, Pager, PanelTitle, projectHref, reportHref, ReportsTable, SkillIcon, versionLabel } from "./WorkspaceUI";
import "./overview.css";

function counted(count: number, singular: string, plural = singular + "s") {
  return `${count} ${count === 1 ? singular : plural}`;
}

type ReviewItem = { report: Report; finding: Finding };

function FindingRow({ report, finding }: ReviewItem) {
  const violation = finding.status === "violation";
  const Icon = violation ? ShieldAlert : CircleAlert;
  return <Link className="ws-queue-link" href={`${reportHref(report)}?tab=evidence&finding=${encodeURIComponent(finding.id)}`}>
    <span className={`ws-queue-icon ${violation ? "is-danger" : "is-review"}`}><Icon size={15} aria-hidden="true" /></span>
    <span className="ws-queue-detail"><strong>{finding.title}</strong><small>{report.name} · {finding.file}:{finding.line}</small></span>
    <span className="ws-queue-type">{violation ? "Policy violation" : "Needs review"}</span>
    <ChevronRight size={15} aria-hidden="true" />
  </Link>;
}

function FindingsList({ items, limit }: { items: ReviewItem[]; limit: number }) {
  const [expanded, setExpanded] = useState(false);
  return <>
    {(expanded ? items : items.slice(0, limit)).map(({ report, finding }) =>
      <FindingRow key={report.id + ":" + finding.id} report={report} finding={finding} />)}
    {items.length > limit && <button type="button" className="ws-inline-button ws-queue-more" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "Show fewer findings" : `Show all ${items.length} findings`}<ChevronDown size={14} aria-hidden="true" /></button>}
  </>;
}

function ChangeList({ items, projectNames }: { items: ReturnType<typeof accessChangeQueue>; projectNames: Map<string, string> }) {
  const [expanded, setExpanded] = useState(false);
  return <>
    {(expanded ? items : items.slice(0, 4)).map(({ change, current }) => {
      const violation = change.after?.status === "violation";
      const Icon = violation ? ShieldAlert : GitCompareArrows;
      const label = violation ? "Policy violation" : change.kind === "removed" ? "No longer observed" : change.kind === "added" ? "Added" : "Changed";
      const target = new URLSearchParams({ tab: "changes", change: change.id });
      return <Link key={current.id + ":" + change.id} className="ws-queue-link" href={reportHref(current) + "?" + target}>
        <span className={`ws-queue-icon ${violation ? "is-danger" : ""}`}><Icon size={15} aria-hidden="true" /></span>
        <span className="ws-queue-detail"><strong>{change.title}</strong>
          <small>{change.detail}</small>
          <small>{projectNames.get(current.projectId) ?? current.name} · {current.revision?.slice(0, 8) || versionLabel(current.version)}{current.scope && " · " + current.scope}</small>
        </span>
        <span className="ws-queue-type">{label}</span><ChevronRight size={15} aria-hidden="true" />
      </Link>;
    })}
    {items.length > 4 && <button type="button" className="ws-inline-button ws-queue-more" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "Show fewer changes" : `Show all ${items.length} changes`}<ChevronDown size={14} aria-hidden="true" /></button>}
  </>;
}

export function Overview() {
  const { workspace } = useWorkspace();
  const [openedAt] = useState(() => Date.now());
  const now = Math.max(openedAt, Date.parse(workspace.reports[0]?.createdAt ?? "") || 0);
  const { reports, open: queued } = workspaceSummary(workspace, now);
  const changes = useMemo(() => accessChangeQueue(workspace), [workspace]);
  const [queueChoice, setQueueChoice] = useState<"findings" | "changes" | null>(null);
  const queueView = queueChoice ?? (changes.length ? "changes" : "findings");
  const snapshots = [...new Map(reports.map(report => [report.importedFrom?.reportId ?? report.id, report])).values()];
  const active = workspace.projects.filter(project => !project.archived && (project.repository || reports.some(report => report.projectId === project.id))).length;
  const violations = queued.filter(item => item.finding.status === "violation").length;
  const recent = reports.slice(0, 4);
  const credentials = recent.reduce((sum, report) => sum + report.findings.filter(finding => finding.credential).length, 0);
  const activity = workspace.activity.length > 0 && (
    <section className="ws-panel">
      <PanelTitle title="Workspace activity" href="/app/activity" action="All activity" />
      <ActivityRows activity={workspace.activity.slice(0, 4)} />
    </section>
  );
  const metrics = [
    { label: "Open findings", value: queued.length, href: reports.length ? "#review-queue" : undefined, icon: ArrowDown },
    { label: "Saved inspections", value: snapshots.length, href: "/app/reports", icon: ArrowUpRight },
    { label: "Active projects", value: active, href: "/app/projects", icon: ArrowUpRight },
  ];

  return (
    <div className="ws-overview">
      <header className="ws-overview-banner">
        <h1>Workspace overview</h1>
        <p>{reports.length ? "Review findings and track changes across your projects." : "Inspect a skill to see which files, credentials, and services it can access."}</p>
        <dl className="ws-stat-strip" aria-label="Workspace summary">
          {metrics.map(({ label, value, href, icon: Icon }) => (
            <div key={label} className="ws-stat">
              <dt>{href ? <Link href={href} onClick={href === "#review-queue" ? () => setQueueChoice("findings") : undefined}>{label}<Icon size={14} aria-hidden="true" /></Link> : label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </header>

      {reports.length === 0 ? <FirstInspection /> : <div className="ws-overview-grid">
        <div className="ws-overview-column">
          <section id="review-queue" className="ws-panel">
            <div className="ws-panel-title"><div><h2>Review queue</h2>
              <p>{queueView === "changes" ? "Changes since the last reviewed baseline." :
                `${counted(violations, "open policy violation")} · ${counted(queued.length - violations, "other finding")}`}</p></div>
              <div className="ws-queue-filter" role="group" aria-label="Review queue view">
                <button type="button" aria-pressed={queueView === "findings"} onClick={() => setQueueChoice("findings")}>Open findings <span>{queued.length}</span></button>
                <button type="button" aria-pressed={queueView === "changes"} onClick={() => setQueueChoice("changes")}>Access changes <span>{changes.length}</span></button>
              </div>
            </div>
            {queueView === "findings" ? <>
              {queued.length === 0 && <p className="ws-inline-empty">No findings require review.</p>}
              <FindingsList items={queued} limit={4} />
            </> : changes.length > 0 ? <ChangeList items={changes} projectNames={new Map(workspace.projects.map(item => [item.id, item.name]))} /> :
              <div className="ws-empty"><h3>{workspace.baselines.length ? "No access changes awaiting review" : "Choose a reviewed baseline"}</h3>
                <p>{workspace.baselines.length ? "Open a project to see its baseline, latest comparison, and coverage notes." : "Select a saved report in a project to track what changes in later inspections."}</p>
                <Link className="ws-text-link" href="/app/projects">View projects<ArrowRight size={14} aria-hidden="true" /></Link>
              </div>}
          </section>
          <section className="ws-panel">
            <PanelTitle title="Recent reports" href="/app/reports" action="All reports"
              detail={`${counted(credentials, "credential finding")} · ${counted(recent.filter(hasPartialCoverage).length, "incomplete analysis", "incomplete analyses")}`} />
            <ReportsTable rows={recent} baselines={workspace.baselines} />
          </section>
        </div>
        <div className="ws-overview-column">
          <InspectionActivity reports={snapshots} />
          {activity}
        </div>
      </div>}
      {!reports.length && activity}
    </div>
  );
}

function ReportListContent() {
  const { workspace, temporary } = useWorkspace();
  const query = useSearchParams();
  const search = (query.get("q") ?? "").trim().toLowerCase();
  const source = query.get("source") ?? "";
  const severity = query.get("severity") ?? "";
  const policy = query.get("policy") ?? "";
  const coverage = query.get("coverage") ?? "";
  const review = query.get("review") ?? "";
  const project = query.get("project") ?? "";
  const date = query.get("since") ?? "";
  const sort = query.get("sort") ?? "";
  const filterCount = [source, severity, policy, coverage, review, project, date].filter(Boolean).length;
  const reports = source === "preview" ? temporary.filter(report => report.id.startsWith("preview-")) : workspace.reports;
  const rows = reports.filter(report => {
    const matches = [report.name, report.version, report.source, report.id, report.revision].some(value => value?.toLowerCase().includes(search));
    const reviewed = reviewClosed(workspace.decisions[report.id]) || (report.findings.length > 0 &&
      report.findings.every(finding => finding.status === "match" || reviewClosed(workspace.findingDecisions[report.id]?.[finding.id])));
    return matches && (source === "archive" ? isDemoReport(report) : !isDemoReport(report)) &&
      (!source || source === "archive" || source === "preview" || report.provenance === source ||
        ((source === "local" || source === "zip") && report.importedFrom?.provenance === source)) &&
      (!severity || report.findings.some(finding => severityOf(finding) === severity)) && (!policy || policyResult(report) === policy) &&
      (!coverage || (coverage === "partial") === hasPartialCoverage(report)) && (!review || (review === "reviewed") === reviewed) &&
      (!project || project === report.projectId) && (!date || report.createdAt.slice(0, 10) >= date);
  }).sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "oldest" ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt));
  const pageSize = workspace.settings.pageSize;
  const rawPage = Number(query.get("page")) || 0;
  const page = Math.max(0, Math.min(Number.isSafeInteger(rawPage) ? rawPage : 0, Math.ceil(rows.length / pageSize) - 1));
  const returnTo = query.size ? "/app/reports?" + query.toString() : undefined;
  function update(key: string, value: string) {
    const next = new URLSearchParams(query);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== "page") next.delete("page");
    window.history.replaceState(null, "", "/app/reports" + (next.size ? "?" + next : ""));
  }
  function filter(name: string, label: string, options: [string, string][]) {
    return <label className="ws-field">{label}<select value={query.get(name) ?? ""} onChange={event => update(name, event.target.value)}>
      <option value="">All</option>{options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>;
  }
  return <>
    <PageHead title="Inspection reports" description="Open an inspection to read its evidence, policy result, and coverage." />
    <section className="ws-panel">
      <div className="ws-toolbar"><label className="ws-search"><Search size={16} /><input aria-label="Search reports" placeholder="Search reports…" value={query.get("q") ?? ""} onChange={event => update("q", event.target.value)} /></label>
        <label className="ws-filter"><ListFilter size={16}/><select aria-label="Sort reports" value={sort} onChange={event => update("sort", event.target.value)}>
          <option value="">Newest first</option><option value="oldest">Oldest first</option><option value="name">Skill name</option>
        </select></label></div>
      <details className="ws-report-filters" open={filterCount > 0}>
        <summary>Report filters{filterCount > 0 && ` (${filterCount} active)`}</summary><div>
          {filter("source", "Source", [["repository", "GitHub"], ["zip", "ZIP upload"], ["local", "Local CLI"], ["imported", "Saved imports"], ["preview", "In this tab"], ["archive", "Historical samples"]])}
          {filter("project", "Project", workspace.projects.map(item => [item.id, item.name]))}
          {filter("severity", "Severity", [["high", "High"], ["medium", "Medium"], ["low", "Low"], ["info", "Informational"]])}
          {filter("policy", "Policy result", ["Violations found", "Review required", "None found in evaluated scope", "Not configured"].map(item => [item, item]))}
          {filter("coverage", "Coverage", [["partial", "Partial"], ["complete", "Evaluated scope"]])}
          {filter("review", "Review status", [["reviewed", "Reviewed"], ["open", "Open"]])}
          <label className="ws-field">Recorded since<input type="date" value={date} onChange={event => update("since", event.target.value)}/></label>
          <button className="ws-button" type="button" onClick={() => window.history.replaceState(null, "", "/app/reports")}>Clear filters</button>
        </div>
      </details>
      {rows.length ? <ReportsTable rows={rows.slice(page * pageSize, (page + 1) * pageSize)} baselines={workspace.baselines} returnTo={returnTo}/> :
        <div className="ws-empty"><Files size={22} aria-hidden="true"/><h2>{search || filterCount ? "No matching reports" : "No inspection reports yet"}</h2>
          <p>{search || filterCount ? "Try another search or change the filters." : "Run an inspection or save a report to add it to this list."}</p></div>}
      <Pager total={rows.length} page={page} pageSize={pageSize} onPage={next => update("page", next ? String(next) : "")}/>
    </section>
  </>;
}

export function ReportList() {
  return <Suspense fallback={<p role="status">Loading reports…</p>}><ReportListContent/></Suspense>;
}

function ProjectRow({ project, reportCount }: { project: Project; reportCount: number }) {
  const policy = useProjectPolicy(project.id);
  return (
    <li>
      <Link className="ws-project" href={projectHref(project.id)}>
        <SkillIcon repository={Boolean(project.repository)} size={16} />
        <div className="ws-project-info">
          <h2>{project.name}</h2>
          {project.description && <p>{project.description}</p>}
          <div className="ws-project-details">
            <span>{reportCount} {reportCount === 1 ? "report" : "reports"}</span>
            {project.repository && <span>{policy.name} · v{policy.version}</span>}
          </div>
        </div>
        <ChevronRight size={15} aria-hidden="true" />
      </Link>
    </li>
  );
}

export function ProjectList() {
  const router = useRouter();
  const { workspace } = useWorkspace();
  const projects = useProjects();
  const [create, setCreate] = useState(false);
  const [repository, setRepository] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(0);
  const rows = projects.filter(item => Boolean(item.archived) === archived && (item.name + " " + (item.repository ?? "")).toLowerCase().includes(query.toLowerCase().trim()));
  const size = workspace.settings.pageSize;
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
  return <><PageHead title="Projects" description="Manage project policies and compare inspections with a reviewed baseline." action={<button className="ws-button" type="button" aria-expanded={create} onClick={() => setCreate(!create)}><Plus size={17}/>Add project</button>} />
    {create && <form className="ws-panel ws-inspect-form ws-compact-form" onSubmit={async event => {
      event.preventDefault(); setPending(true); setError("");
      try { const project = await reviewService.createProject(repository); router.push(projectHref(project.id)); }
      catch (cause) { setError(cause instanceof Error ? cause.message : "Could not create the project."); }
      finally { setPending(false); }
    }}><label className="ws-field">Public GitHub repository<input type="url" required placeholder="https://github.com/owner/repository" value={repository} onChange={event => setRepository(event.target.value)}/></label>
      <button className="ws-button ws-primary" type="submit" disabled={pending}>{pending ? "Creating…" : "Create project"}</button>
      {error && <p role="alert">{error}</p>}
    </form>}
    <div className="ws-toolbar ws-project-toolbar"><label className="ws-search"><Search size={16}/><input aria-label="Search projects" placeholder="Search projects…" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }}/></label>
      <label className="ws-filter"><select aria-label="Project state" value={archived ? "archived" : "active"} onChange={event => { setArchived(event.target.value === "archived"); setPage(0); }}><option value="active">Active projects</option><option value="archived">Archived projects</option></select></label></div>
    {rows.length ? <ul className="ws-projects" aria-label="Projects">{rows.slice(current * size, (current + 1) * size).map(project =>
      <ProjectRow key={project.id} project={project} reportCount={workspace.reports.filter(report => report.projectId === project.id).length} />
    )}</ul> :
      <div className="ws-panel ws-empty"><FolderClosed size={22} aria-hidden="true" />
        <h2>{query.trim() ? "No matching projects" : archived ? "No archived projects" : "No active projects"}</h2>
        <p>{query.trim() ? "Try another project name or repository." : archived ? "Projects you archive appear here." : "Add a GitHub repository or import a report to create a project."}</p>
      </div>}
    {rows.length > size && <Pager total={rows.length} page={current} pageSize={size} onPage={setPage}/>}
  </>;
}

function ProjectEdit({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(project);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  return <>
    <button className="ws-button" type="button" aria-expanded={open} onClick={() => { setDraft(project); setOpen(!open); }}>Edit project</button>
    {open && <form className="ws-panel ws-inspect-form ws-compact-form" onSubmit={async event => {
      event.preventDefault(); setSaving(true); setError("");
      try { await reviewService.updateProject(draft); setOpen(false); }
      catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update the project."); }
      finally { setSaving(false); }
    }}><label className="ws-field">Name<input required maxLength={120} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })}/></label>
      <label className="ws-field">Description<textarea rows={2} maxLength={500} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })}/></label>
      <label className="ws-check"><input type="checkbox" checked={Boolean(draft.archived)} onChange={event => setDraft({ ...draft, archived: event.target.checked })}/>Archive project</label>
      <button className="ws-button ws-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save project"}</button>{error && <p role="alert">{error}</p>}
    </form>}
  </>;
}

export function ProjectHistory({ id }: { id: string }) {
  const { workspace } = useWorkspace();
  const project = useProject(id);
  const reports = workspace.reports.filter(report => report.projectId === id);
  const policy = useProjectPolicy(id);
  const [page, setPage] = useState(0);
  if (!project) return <MissingProject />;
  const size = workspace.settings.pageSize;
  const current = Math.min(page, Math.max(0, Math.ceil(reports.length / size) - 1));
  const { open } = workspaceSummary(workspace);
  const findings = open.filter(item => item.report.projectId === id);
  const activity = workspace.activity.filter(item => item.projectId === id);
  return <>
    <PageHead title={project.name} description={project.description} back={{ href: "/app/projects", label: "All projects" }} action={project.repository ? <InspectAction project={project} /> : undefined} />
    <div className="ws-project-meta"><div>{project.repository && <a className="ws-text-link" href={project.repository} rel="noreferrer" target="_blank">{project.repository}<ArrowUpRight size={14}/></a>}
      <p>{project.ref ? "Default ref " + project.ref + " · " : ""}{counted(findings.length, "open finding")}{project.archived ? " · Archived" : ""}</p></div>
      <ProjectEdit project={project} key={project.id}/>
    </div>
    {project.repository && <div className="ws-policy-strip"><span className="ws-skill-icon"><Check size={18} /></span><div><span>Current project policy</span><strong>{policy.name} <small>v{policy.version}</small></strong></div><Link className="ws-text-link" href={projectHref(project.id) + "/policy"}>Edit policy<ArrowRight size={14} /></Link></div>}
    <ProjectBaselines key={id} projectId={id} reports={reports} />
    {!!findings.length && <section className="ws-panel ws-project-section"><PanelTitle title="Open findings" /><FindingsList items={findings} limit={6} /></section>}
    <section className="ws-panel ws-project-section"><PanelTitle title="Inspection history" href={reports.length > 1 ? "/app/compare/" + encodeURIComponent(reports[0].id) : undefined} action="Compare snapshots"/>
      {reports.length ? <ReportsTable rows={reports.slice(current * size, (current + 1) * size)} baselines={workspace.baselines} /> : <p className="ws-inline-empty">No inspections are saved for this project.</p>}
      {reports.length > size && <Pager total={reports.length} page={current} pageSize={size} onPage={setPage}/>}
    </section>
    {!!activity.length && <section className="ws-panel ws-project-section"><PanelTitle title="Project activity"/><ActivityRows activity={activity.slice(0, 8)}/></section>}
  </>;
}
