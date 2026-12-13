import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, BookmarkCheck, Check, ChevronRight, CircleAlert, CircleDashed, FileJson2, GitBranch, ScanLine, ShieldAlert } from "lucide-react";
import { coverageLabel, hasPartialCoverage, policyResult } from "@/lib/evaluation";
import type { AccessBaseline, Project, Report } from "@/lib/model";
import { provenanceLabel } from "@/lib/report-summary";

export const reportHref = (report: Report) => "/app/reports/" + encodeURIComponent(report.id);
export const projectHref = (id: string) => "/app/projects/" + encodeURIComponent(id);
export function inspectHref(project?: Project) {
  if (!project?.repository) return "/app/inspect";
  const params = new URLSearchParams({ repository: project.repository });
  if (project.ref) params.set("ref", project.ref);
  return `/app/inspect?${params}`;
}
export const versionLabel = (version: string) => /^\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?$/.test(version) ? "v" + version : version;
export function formatDate(date: string) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(date));
}

export function SkillIcon({ repository, size = 18 }: { repository: boolean; size?: number }) {
  const Icon = repository ? GitBranch : FileJson2;
  return <span className="ws-skill-icon"><Icon size={size} aria-hidden="true" /></span>;
}

export function InspectAction({ project }: { project?: Project } = {}) {
  return <Link href={inspectHref(project)} className="ws-button ws-primary"><ScanLine size={17} />{project ? "Inspect repository" : "New inspection"}</Link>;
}

export function PageHead({ title, description, action, back }: { title: string; description: string; action?: ReactNode; back?: { href: string; label: string } }) {
  return <header className="ws-pagehead">{back && <Link className="ws-back" href={back.href}><ArrowLeft size={15} />{back.label}</Link>}
    <div className="ws-head-row"><div><h1>{title}</h1><p>{description}</p></div>{action && <div className="ws-head-action">{action}</div>}</div>
  </header>;
}

export function PanelTitle({ title, detail, href, action }: { title: string; detail?: string; href?: string; action?: string }) {
  return <div className="ws-panel-title">
    <div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>
    {href && <Link className="ws-text-link" href={href}>{action}<ArrowUpRight size={14} aria-hidden="true" /></Link>}
  </div>;
}

export function PolicyBadge({ report }: { report: Report }) {
  const result = policyResult(report);
  if (result === "Not configured") return <span className="ws-status is-neutral"><CircleDashed size={13} />{result}</span>;
  if (result === "Violations found") return <span className="ws-status is-danger"><ShieldAlert size={13} />{result}</span>;
  if (result === "None found in evaluated scope") return <span className="ws-status is-good"><Check size={13} />None in evaluated scope</span>;
  return <span className="ws-status is-review"><CircleAlert size={13} />{result}</span>;
}

export function ReportsTable({ rows, baselines, returnTo }: { rows: Report[]; baselines: AccessBaseline[]; returnTo?: string }) {
  const baselineIds = new Set(baselines.map(item => item.reportId));
  function href(report: Report) {
    return reportHref(report) + (returnTo ? "?" + new URLSearchParams({ from: returnTo }) : "");
  }
  return <div className="ws-report-table" role="table" aria-label="Inspection reports">
    <div className="ws-tr ws-th" role="row"><span role="columnheader">Skill / version</span><span role="columnheader">Policy result</span><span role="columnheader">Report date</span><span role="columnheader" className="ws-sr">Open report</span></div>
    {rows.map(report => <div className="ws-tr" role="row" key={report.id}>
      <div className="ws-skill-cell" role="cell">
        <SkillIcon repository={report.provenance === "repository"} />
        <div>
          <Link href={href(report)}>{report.name}</Link>
          <small>{versionLabel(report.version)}<i>·</i>{report.provenance === "repository" && report.policy ? `Policy v${report.policy.version}` : provenanceLabel(report)}
            {baselineIds.has(report.id) && <span className="ws-baseline-tag"><BookmarkCheck size={12} aria-hidden="true" />Reviewed baseline</span>}
          </small>
        </div>
      </div>
      <div role="cell" className="ws-report-status"><PolicyBadge report={report} />{hasPartialCoverage(report) &&
        !["Incomplete coverage", "No source evaluated"].includes(policyResult(report)) &&
        <span className="ws-coverage-note"><CircleAlert size={12} />{coverageLabel(report)}</span>}</div>
      <span role="cell" className="ws-date"><time dateTime={report.createdAt}>{formatDate(report.createdAt)}</time></span>
      <span role="cell" className="ws-row-end"><Link aria-label={"Open " + report.name + " " + versionLabel(report.version) + " report"} href={href(report)}><ChevronRight size={17} /></Link></span>
    </div>)}
  </div>;
}

export function Pager({ total, page, pageSize, onPage }: { total: number; page: number; pageSize: number; onPage: (page: number) => void }) {
  return <div className="ws-pager">
    <span role="status">{total ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, total)} of ${total}` : "0 results"}</span>
    {total > pageSize && <div><button className="ws-button" type="button" disabled={!page} onClick={() => onPage(page - 1)}>Previous</button>
      <button className="ws-button" type="button" disabled={(page + 1) * pageSize >= total} onClick={() => onPage(page + 1)}>Next</button></div>}
  </div>;
}

export function MissingProject() {
  return <div className="ws-empty ws-missing"><CircleDashed size={32} /><h1>Project unavailable</h1><p>This workspace has no project with that identifier.</p><Link href="/app/projects" className="ws-button ws-primary">Back to projects</Link></div>;
}
