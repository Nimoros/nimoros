"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowRight, Ban, Check, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, Clock3, CodeXml, FileJson2, FileText, FlaskConical, GitBranch, GitCommitHorizontal, Github, Info, ScanLine, ShieldCheck, Terminal, Upload } from "lucide-react";
import { brand } from "@/lib/brand";
import { parseInspectionSource } from "@/lib/repository";
import { reviewService, type InspectionJob, type JobStatus } from "@/lib/review";
import { sampleCatalog } from "@/lib/samples";
import { refreshWorkspace, reviewState, WorkspaceRequestError } from "@/lib/store";
import { useWorkspace } from "@/lib/use-review";
import { activeJob } from "@/lib/workspace";
import { reportHref } from "./WorkspaceUI";
import "./repository-inspection.css";

const modes = [
  { id: "repository", label: "GitHub", Icon: Github },
  { id: "cli", label: "Local CLI", Icon: Terminal },
  { id: "local", label: "Import report", Icon: FileJson2 },
  { id: "sample", label: "Samples", Icon: FlaskConical },
] as const;
type Mode = (typeof modes)[number]["id"];

function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div className={"ws-notice" + (error ? " is-error" : "")} role={error ? "alert" : "status"}>
    {error ? <CircleAlert size={17} aria-hidden="true" /> : <Info size={17} aria-hidden="true" />}<div>{children}</div>
  </div>;
}

function inspectionError(message: string) {
  const reset = /^GitHub’s API limit was reached\. Retry after (\d{4}-\d\d-\d\dT[\d:.]+Z)\.$/.exec(message)?.[1];
  if (!reset) return message;
  const local = new Intl.DateTimeFormat("en", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short",
  });
  return <>GitHub’s API limit was reached. Retry after <time dateTime={reset}>{local.format(new Date(reset))}</time> or <Link href="/analyze">upload a ZIP</Link>.</>;
}

const stageLabels: Record<JobStatus, string> = {
  queued: "Queued", fetching: "Fetching commit", parsing: "Parsing and tracing source", evaluating: "Evaluating policy",
  generating: "Generating report", completed: "Completed", failed: "Failed", cancelled: "Cancelled",
};

const inspectionStages = [
  { id: "fetching", label: "Fetch commit", detail: "Resolve the ref and load its source.", Icon: GitCommitHorizontal },
  { id: "parsing", label: "Analyze source", detail: "Trace access and credential references.", Icon: CodeXml },
  { id: "evaluating", label: "Evaluate policy", detail: "Check findings against project rules.", Icon: ShieldCheck },
  { id: "generating", label: "Generate report", detail: "Save evidence and analysis coverage.", Icon: FileText },
] as const;

function JobBadge({ status, label }: { status?: JobStatus; label?: string }) {
  const Icon = status === "failed" ? CircleAlert : status === "cancelled" ? Ban :
    status === "queued" ? Clock3 : status === "completed" ? CheckCircle2 : ScanLine;
  return <span className="ws-repository-status" data-status={status ?? "idle"}>
    <Icon size={13} aria-hidden="true" />{label ?? (status && stageLabels[status])}
  </span>;
}

function InspectionProgress({ status, reportId, error }: { status?: JobStatus; reportId?: string; error: string }) {
  const currentStage = inspectionStages.findIndex(stage => stage.id === status);
  const hasProgress = currentStage !== -1 || status === "queued" || status === "completed";

  return (
    <div className="ws-repository-progress">
      <details open key={hasProgress ? "progress" : "steps"}>
        <summary>{hasProgress ? "Inspection progress" : "Inspection steps"}<ChevronDown aria-hidden="true" size={15} /></summary>
        <ol className="ws-repository-steps">
          {inspectionStages.map(({ id, label, detail, Icon }, index) => {
            const complete = status === "completed" || index < currentStage;
            const current = index === currentStage;
            return (
              <li key={id} data-state={complete ? "complete" : current ? "current" : "waiting"} aria-current={current ? "step" : undefined}>
                <span className="ws-repository-step-icon">
                  {complete ? <Check size={15} aria-hidden="true" /> : <Icon size={15} aria-hidden="true" />}
                </span>
                <div>
                  <strong>{label}{complete && <span className="ws-sr"> completed</span>}</strong>
                  <p>{detail}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </details>
      {error && <Notice error>{error}</Notice>}
      {reportId && (
        <Link className="ws-text-link ws-repository-report" href={"/app/reports/" + encodeURIComponent(reportId)}>
          Open report <ArrowRight size={14} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

// Leave incomplete or conflicting values editable and show validation errors on submit.
function inspectionFields(repository: string, ref: string, scope: string) {
  try { return parseInspectionSource(repository, ref, scope); }
  catch { return { repository, ref, scope }; }
}

function RepositoryForm({ repository, reference, directory, resume, version }: { repository: string; reference: string; directory: string; resume: string; version: string }) {
  const router = useRouter();
  const { workspace } = useWorkspace();
  const prior = workspace.jobs.find(job => job.id === resume);
  const [url, setUrl] = useState(prior?.repository ?? repository);
  const [ref, setRef] = useState(prior?.ref ?? reference);
  const [scope, setScope] = useState(prior?.scope ?? directory);
  const [policyVersion, setPolicyVersion] = useState(prior?.policyVersion?.toString() ?? version);
  const [job, setJob] = useState<InspectionJob | null>(prior ?? null);
  const [resumeId, setResumeId] = useState(resume);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [busy, setBusy] = useState(false);
  const requestKey = useRef("");
  const pending = busy || Boolean(job && activeJob(job.status));
  const project = workspace.projects.find(item => item.repository?.toLowerCase() === url.trim().replace(/(?:\.git)?\/$|\.git$/i, "").toLowerCase());
  const versions = project ? workspace.policyHistory[project.id] ?? [] : [];
  const jobId = job?.id ?? resumeId;
  const polling = job ? activeJob(job.status) : Boolean(resumeId);
  const status = busy ? "queued" : job?.status;
  const statusLabel = busy ? "Submitting…" : status ? stageLabels[status] : resumeId ? "Checking inspection…" : "";
  const recentJobs = workspace.jobs.slice(0, 5).map(item =>
    job && item.id === job.id && item.updatedAt <= job.updatedAt ? job : item);

  useEffect(() => {
    if (!jobId || !polling) return;
    const controller = new AbortController();
    const workspaceScope = reviewState.getSnapshot().scope;
    const stopped = () => controller.signal.aborted || reviewState.getSnapshot().scope !== workspaceScope;
    let timer: ReturnType<typeof setTimeout>;
    let retryDelay = 1800;
    async function poll() {
      try {
        const next = await reviewService.getJob(jobId, controller.signal);
        if (stopped()) return;
        retryDelay = 1800;
        setPollError("");
        if (next.status === "completed" && next.reportId) {
          await refreshWorkspace();
          if (stopped()) return;
          router.push("/app/reports/" + next.reportId);
        } else if (activeJob(next.status)) timer = setTimeout(poll, 650);
        else void refreshWorkspace();
        setJob(current => !current || current.updatedAt <= next.updatedAt ? next : current);
      } catch (cause) {
        if (stopped()) return;
        if (cause instanceof WorkspaceRequestError && cause.status >= 400 && cause.status < 500 &&
            ![408, 425, 429].includes(cause.status)) {
          requestKey.current = "";
          setJob(null);
          setResumeId("");
          setPollError("");
          setError(cause.message);
          if (cause.status === 401 || cause.status === 403) void refreshWorkspace();
          return;
        }
        setPollError(cause instanceof Error ? cause.message : "Could not check the job.");
        timer = setTimeout(poll, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 30_000);
      }
    }
    timer = setTimeout(poll, 150);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [jobId, polling, router]);

  function edit() { requestKey.current = ""; setError(""); setPollError(""); setJob(null); setResumeId(""); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError("");
    setPollError("");
    try {
      const source = parseInspectionSource(url, ref, scope);
      setBusy(true);
      if (job && !activeJob(job.status)) requestKey.current = "";
      requestKey.current ||= crypto.randomUUID();
      const queued = await reviewService.queueInspection({ ...source,
        policyVersion: policyVersion ? Number(policyVersion) : undefined }, requestKey.current);
      setJob(queued);
      if (queued.status === "completed" && queued.reportId) router.push("/app/reports/" + queued.reportId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The repository could not be inspected.");
    } finally { setBusy(false); }
  }

  async function cancel() {
    if (!job) return;
    try { setJob(await reviewService.cancelInspection(job.id)); setError(""); setPollError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not cancel inspection."); }
  }

  return (
    <div className="ws-repository-inspection">
      <section className="ws-panel ws-repository-console" aria-labelledby="ws-repository-title">
        <header className="ws-repository-head">
          <div className="ws-repository-title">
            <h2 id="ws-repository-title"><Github size={23} aria-hidden="true" />GitHub repository</h2>
            <p>Paste a public GitHub folder URL to fill in the version and directory, or enter a repository URL to choose them yourself.</p>
          </div>
          <div role="status">{statusLabel && <JobBadge status={status} label={statusLabel} />}</div>
        </header>
        <form className="ws-repository-form" onSubmit={submit} aria-labelledby="ws-repository-title" aria-busy={pending}>
          <label className="ws-field">
            Repository or folder URL
            <span className="ws-repository-url">
              <GitBranch size={17} aria-hidden="true" />
              <input type="url" name="repository" required maxLength={512} placeholder="https://github.com/owner/repo"
                autoCapitalize="none" spellCheck={false} value={url} disabled={pending}
                onChange={event => { setUrl(event.target.value); setPolicyVersion(""); edit(); }}
                onBlur={() => {
                  const source = inspectionFields(url, ref, scope);
                  setUrl(source.repository);
                  setRef(source.ref);
                  setScope(source.scope);
                }} />
            </span>
            {project && <small>Project · {project.name}</small>}
          </label>
          <fieldset className="ws-repository-options" disabled={pending}>
            <legend className="ws-sr">Inspection options</legend>
            <div className="ws-repository-option-row">
              <label className="ws-field">
                Branch, tag, or commit
                <input name="ref" value={ref} maxLength={255} placeholder="Default branch" autoCapitalize="none"
                  spellCheck={false} onChange={event => { setRef(event.target.value); edit(); }} />
              </label>
              <label className="ws-field">
                Skill directory
                <input name="scope" value={scope} maxLength={240} placeholder="e.g. skills/my-skill" autoCapitalize="none"
                  spellCheck={false} onChange={event => { setScope(event.target.value); edit(); }} />
              </label>
            </div>
            <label className="ws-field">
              Project policy
              <select name="policy" value={policyVersion} onChange={event => { setPolicyVersion(event.target.value); edit(); }}>
                <option value="">Current project policy</option>
                {versions.map(({ policy }) => <option key={policy.version} value={policy.version}>{policy.name} · v{policy.version}</option>)}
              </select>
            </label>
          </fieldset>
          {(error || (!busy && job?.error)) && <Notice error>{inspectionError(error || job?.error || "")}</Notice>}
          <div className="ws-form-actions">
            <button className="ws-button ws-primary" type="submit" disabled={pending}>
              <ScanLine size={16} aria-hidden="true" />
              {pending ? "Inspecting…" : job?.status === "failed" || job?.status === "cancelled" ? "Retry inspection" : "Run inspection"}
            </button>
            {job && activeJob(job.status) && (
              <button type="button" className="ws-button" onClick={() => void cancel()}>Cancel inspection</button>
            )}
          </div>
        </form>
      </section>
      <aside className="ws-panel ws-repository-guide" aria-label="Inspection details">
        <InspectionProgress status={status} reportId={busy ? undefined : job?.reportId} error={pollError} />
        <footer className="ws-repository-scope">
          <p><CodeXml size={16} aria-hidden="true" /><span>Checks Python, Java, Rust, Go, JavaScript, TypeScript and more, including code blocks in <code>SKILL.md</code>.</span></p>
          <Link className="ws-text-link" href="/docs#scope">Supported checks <ArrowRight size={14} aria-hidden="true" /></Link>
        </footer>
      </aside>
      {recentJobs.length > 0 && (
        <section className="ws-job-list" aria-labelledby="ws-repository-history-title">
          <h2 id="ws-repository-history-title"><Clock3 size={17} aria-hidden="true" />Recent inspections</h2>
          <ul>
            {recentJobs.map(item => (
              <li key={item.id}>
                <Link href={"/app/inspect?job=" + encodeURIComponent(item.id)}>
                  <span className="ws-repository-history-source">
                    <strong>{item.repository.replace("https://github.com/", "")}</strong>
                    <small>{item.ref || "Default branch"}{item.scope && " · " + item.scope}</small>
                  </span>
                  <JobBadge status={item.status} />
                  <ChevronRight size={15} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function LocalForm() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function open(file?: File) {
    if (!file || reading) return;
    setError("");
    if (file.size > 2 * 1024 * 1024) { setError("Choose a report smaller than 2 MB."); return; }
    setReading(true);
    try {
      const workspaceScope = reviewState.getSnapshot().scope;
      const json = await file.text();
      if (!input.current || reviewState.getSnapshot().scope !== workspaceScope) return;
      const report = reviewService.openReport(json);
      router.push(reportHref(report));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "This file could not be read as a report.");
      setReading(false);
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  return <section className="ws-panel ws-inspect-form" aria-busy={reading}>
    <h2><FileJson2 size={17} aria-hidden="true" />Import a report</h2>
    <p>Open a {brand.name} report in this tab. Select <strong>Save to workspace</strong> on the report to keep a copy.</p>
    <div className={"ws-upload" + (dragging ? " is-dragging" : "")} onDragOver={event => { event.preventDefault(); if (!reading) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); void open(event.dataTransfer.files[0]); }}>
      <Upload size={24} aria-hidden="true" /><strong>Drop your report here</strong><small>Schema version 1 JSON · Up to 2 MB</small>
      <button type="button" className="ws-button ws-primary" onClick={() => input.current?.click()} disabled={reading}>{reading ? "Importing report…" : "Choose JSON file"}</button>
      <input className="ws-hidden-file" ref={input} type="file" aria-label="Local report JSON" accept=".json,application/json" disabled={reading} onChange={event => void open(event.target.files?.[0])} />
    </div>
    {error && <Notice error>{error}</Notice>}
    <div className="ws-form-actions"><Link className="ws-text-link" href="/app/reports">View saved reports <ArrowRight size={14} aria-hidden="true" /></Link></div>
  </section>;
}

function LocalCli() {
  return <section className="ws-panel ws-inspect-form">
    <h2><Terminal size={17} aria-hidden="true" />Inspect local source</h2>
    <p>From the {brand.name} checkout, run this command with the path to your skill directory.</p>
    <pre className="ws-command"><code>npm run nimoros -- inspect ./skill --out report.json</code></pre>
    <p>Import the resulting <code>report.json</code> to read its findings.</p>
    <div className="ws-form-actions"><Link className="ws-button ws-primary" href="/app/inspect?mode=local">Import report <ArrowRight size={15} aria-hidden="true" /></Link>
      <Link className="ws-button" href="/docs#workflows">CLI instructions</Link></div>
  </section>;
}

function Samples() {
  return <div className="ws-samples ws-panel">{sampleCatalog.map(sample => (
    <article key={sample.id} className="ws-sample">
      <div><h2>{sample.name}</h2><p>{sample.description}</p></div>
      <Link className="ws-text-link" href={"/app/reports/" + sample.reportId} aria-label={"View report for " + sample.name}>View report <ArrowRight size={14} aria-hidden="true" /></Link>
    </article>
  ))}</div>;
}

function InspectView({ initialMode, ...source }: { repository: string; reference: string; directory: string; resume: string; version: string; initialMode: Mode }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  function keys(event: KeyboardEvent, index: number) {
    const next = event.key === "ArrowRight" ? (index + 1) % modes.length :
      event.key === "ArrowLeft" ? (index + modes.length - 1) % modes.length :
      event.key === "Home" ? 0 : event.key === "End" ? modes.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    setMode(modes[next].id);
    tabs.current[next]?.focus();
  }
  return <div className="ws-inspection">
    <div className="ws-mode-tabs ws-inspection-tabs" role="tablist" aria-label="Inspection source">
      {modes.map(({ id, label, Icon }, index) => <button key={id} type="button" ref={node => { tabs.current[index] = node; }} role="tab" id={"mode-" + id} aria-controls={"panel-" + id} aria-selected={mode === id} tabIndex={mode === id ? 0 : -1} onKeyDown={event => keys(event, index)} onClick={() => setMode(id)}>
        <Icon size={15} aria-hidden="true" />{label}
      </button>)}
    </div>
    {modes.map(({ id }) => <div className="ws-inspection-tab" role="tabpanel" id={"panel-" + id} aria-labelledby={"mode-" + id} key={id} hidden={mode !== id}>
      {id === "repository" && <RepositoryForm {...source}/>}
      {id === "local" && <LocalForm/>}
      {id === "cli" && <LocalCli/>}
      {id === "sample" && <Samples/>}
    </div>)}
  </div>;
}

export default function Inspect() {
  const params = useSearchParams();
  const { repository, ref, scope: directory } = inspectionFields(
    params.get("repository") ?? "", params.get("ref") ?? "", params.get("scope") ?? "");
  const resume = params.get("job") ?? "";
  const version = params.get("policy") ?? "";
  const mode = modes.find(item => item.id === params.get("mode"))?.id ?? "repository";
  return <InspectView key={JSON.stringify([repository, ref, mode, directory, resume, version])} repository={repository} reference={ref}
    directory={directory} resume={resume} version={version} initialMode={mode} />;
}
