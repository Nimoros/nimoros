import type { AccessBaseline, Decision, InspectionInput, InspectionJob, Policy, Project, Report, SavedComparison, WorkspaceSettings, WorkspaceSnapshot } from "./model";
import { parseReport } from "./validation";
import { emptyWorkspace, type WorkspaceAction } from "./workspace";
import { assembleWorkspace, ChangedIndex, type WorkspaceIndex } from "./workspace-index";

type State = {
  scope: string;
  status: "loading" | "ready" | "error";
  workspace: WorkspaceSnapshot;
  error: string;
  temporary: Report[];
  localDecisions: Record<string, Decision>;
  localFindingDecisions: Record<string, Record<string, Decision>>;
};

const initial: State = { scope: "", status: "loading", workspace: emptyWorkspace, error: "", temporary: [], localDecisions: {}, localFindingDecisions: {} };
const listeners = new Set<() => void>();
let current = initial;
let generation = 0;
let refreshing: Promise<void> | null = null;
let migrated = false;
const sampleLoads = new Map<string, Promise<Report[]>>();
const legacyKeys = ["flowmead.workspace.v1", "rillvet.workspace.v1"];

export class WorkspaceRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "WorkspaceRequestError";
  }
}

function publish(state: State) {
  current = state;
  listeners.forEach((listener) => listener());
}

function switchWorkspace(scope: string) {
  // Reset before loading report pages. Nothing from the previous account should
  // remain visible while the new workspace loads, even if that request fails.
  generation++;
  sampleLoads.clear();
  publish({ ...initial, scope });
}

function reloadSession() {
  switchWorkspace("");
  // A read already in flight may have been sent with the old session cookie.
  refreshing = null;
  void refreshWorkspace();
}

function checkGeneration(started: number) {
  if (started !== generation) throw new DOMException("Workspace changed. Try again.", "AbortError");
}

async function readResponse(response: Response, started: number) {
  let data;
  try { data = await response.json(); }
  catch {
    if (response.ok) throw new Error("The workspace service did not respond. Try again.");
  }
  checkGeneration(started);
  if (!response.ok) throw new WorkspaceRequestError(response.status,
    typeof data?.error === "string" ? data.error : "The workspace request failed.");
  return data;
}

async function accept(index: WorkspaceIndex, started: number) {
  const { scope } = index;
  const workspace = await assembleWorkspace(index, current.workspace.reports, async (after, limit) => {
    checkGeneration(started);
    const query = new URLSearchParams({ view: "reports", scope, after, limit: String(limit) });
    const page = await getJSON<{ reports: Report[] }>(query);
    return page.reports;
  });
  checkGeneration(started);
  if (workspace.revision < current.workspace.revision) return;
  publish({ ...current, scope, status: "ready", workspace, error: "" });
}

async function request<T>(action?: WorkspaceAction): Promise<T> {
  let started = generation;
  const query = new URLSearchParams({ view: "index" });
  if (!action && current.status === "ready") query.set("since", current.scope + "." + current.workspace.revision);
  const response = await fetch("/api/workspace?" + query, {
    cache: "no-store",
    ...(action ? {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action),
    } : {}),
  });
  let data;
  try { data = await readResponse(response, started); }
  catch (error) {
    checkGeneration(started);
    if (response.status === 401) {
      if (action) reloadSession();
      else switchWorkspace("");
    } else if (response.status === 409 && action) {
      void refreshWorkspace();
    }
    throw error;
  }
  checkGeneration(started);
  let index = data;
  for (let attempt = 0; !index.unchanged; attempt++) {
    if (index.scope !== current.scope) {
      if (action && current.scope) {
        reloadSession();
        throw new DOMException("Workspace changed. Try again.", "AbortError");
      }
      switchWorkspace(index.scope);
      started = generation;
    }
    try { await accept(index, started); break; }
    catch (error) {
      checkGeneration(started);
      // The session may expire between a valid index and its report pages.
      if (error instanceof WorkspaceRequestError && error.status === 401) {
        if (action) reloadSession();
        else switchWorkspace("");
        throw error;
      }
      const changed = error instanceof ChangedIndex || (error instanceof WorkspaceRequestError && error.status === 409);
      if (!changed || attempt > 0) throw error;
      // A concurrent deletion can move the page boundary. Retry only the
      // index read so the original mutation cannot be applied twice.
      index = await getJSON<WorkspaceIndex>(new URLSearchParams({ view: "index" }));
      checkGeneration(started);
    }
  }
  checkGeneration(started);
  return data.result;
}

export function refreshWorkspace() {
  if (refreshing) return refreshing;
  if (current.status === "error") publish({ ...current, status: "loading" });
  const pending = request().then(() => {
    if (!migrated) void recoverLegacy();
  }).catch((error: unknown) => {
    if (refreshing !== pending || current.status === "ready") return;
    publish({ ...current, status: "error", workspace: emptyWorkspace, error: error instanceof Error ? error.message : "The workspace could not be loaded." });
  }).finally(() => { if (refreshing === pending) refreshing = null; });
  refreshing = pending;
  return pending;
}

async function recoverLegacy() {
  migrated = true;
  try {
    if (window.localStorage.getItem("nimoros.legacy-recovered")) return;
    const snapshots = legacyKeys.flatMap(key => {
      const item = window.localStorage.getItem(key);
      return item && item.length <= 512 * 1024 ? [item] : [];
    });
    if (snapshots.length) {
      await mutate<number>({ action: "migrate-legacy", snapshots });
      window.localStorage.setItem("nimoros.legacy-recovered", "1");
    }
  } catch { /* Original browser backups remain available for a later retry. */ }
}

async function getJSON<T>(query: URLSearchParams, signal?: AbortSignal): Promise<T> {
  const started = generation;
  const response = await fetch("/api/workspace?" + query, { cache: "no-store", signal });
  return readResponse(response, started);
}

function addTemporary(reports: Report[], decisions: Record<string, Decision> = {}, findingDecisions: State["localFindingDecisions"] = {}) {
  const ids = new Set(reports.map(report => report.id));
  publish({ ...current, temporary: [...reports, ...current.temporary.filter(report => !ids.has(report.id))],
    localDecisions: { ...current.localDecisions, ...decisions }, localFindingDecisions: { ...current.localFindingDecisions, ...findingDecisions } });
}

async function mutate<T>(action: WorkspaceAction): Promise<T> {
  return request<T>(action);
}

function sessionChanged(event: StorageEvent) {
  if (event.key === "nimoros.session-change") window.location.reload();
}

export const reviewState = {
  getSnapshot: () => current,
  getServerSnapshot: () => initial,
  subscribe(listener: () => void) {
    listeners.add(listener);
    if (listeners.size === 1) {
      void refreshWorkspace();
      window.addEventListener("focus", refreshWorkspace);
      window.addEventListener("storage", sessionChanged);
    }
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        window.removeEventListener("focus", refreshWorkspace);
        window.removeEventListener("storage", sessionChanged);
      }
    };
  },
};

export const reviewService = {
  async getReport(id: string, signal: AbortSignal) {
    return (await getJSON<{ report: Report }>(new URLSearchParams({ report: id }), signal)).report;
  },
  inspect(repository: string, ref: string) {
    return mutate<Report>({ action: "inspect", repository, ref });
  },
  queueInspection(input: InspectionInput, requestKey: string) {
    return mutate<InspectionJob>({ action: "queue-inspection", ...input, requestKey });
  },
  async getJob(jobId: string, signal?: AbortSignal) {
    return (await getJSON<{ job: InspectionJob }>(new URLSearchParams({ job: jobId }), signal)).job;
  },
  cancelInspection(jobId: string) {
    return mutate<InspectionJob>({ action: "cancel-inspection", jobId });
  },
  openReport(json: string) {
    const { report, decision, findingDecisions } = parseReport(json);
    const importedFrom = report.importedFrom ?? { reportId: report.id, projectId: report.projectId, provenance: report.provenance };
    const id = "preview-" + crypto.randomUUID();
    const preview: Report = { ...report, id, projectId: "preview-" + importedFrom.projectId, provenance: "imported", importedFrom };
    addTemporary([preview], decision ? { [id]: decision } : undefined, { [id]: findingDecisions });
    return preview;
  },
  loadSamples(project: string) {
    const loaded = sampleLoads.get(project);
    if (loaded) return loaded;
    const started = generation;
    const pending = getJSON<{ reports: Report[] }>(new URLSearchParams({ sample: project })).then(({ reports }) => {
      checkGeneration(started);
      addTemporary(reports);
      return reports;
    }).catch(error => {
      if (sampleLoads.get(project) === pending) sampleLoads.delete(project);
      throw error;
    });
    sampleLoads.set(project, pending);
    return pending;
  },
  importReport(json: string) {
    return mutate<Report>({ action: "import", json });
  },
  savePolicy(projectId: string, policy: Policy) {
    return mutate<Policy>({ action: "policy", projectId, policy });
  },
  createProject(repository: string) { return mutate<Project>({ action: "create-project", repository }); },
  updateProject(project: Project) {
    return mutate<Project>({ action: "update-project", projectId: project.id, name: project.name, description: project.description, archived: Boolean(project.archived) });
  },
  saveDecision(reportId: string, decision: Decision, findingId?: string) {
    return mutate<void>({ action: "decision", reportId, decision, findingId });
  },
  saveSettings(settings: WorkspaceSettings) { return mutate<WorkspaceSettings>({ action: "settings", settings }); },
  saveComparison(beforeId: string, afterId: string) { return mutate<SavedComparison>({ action: "save-comparison", beforeId, afterId }); },
  setBaseline(projectId: string, reportId: string, expectedReportId: string | null) {
    return mutate<AccessBaseline>({ action: "set-baseline", projectId, reportId, expectedReportId });
  },
  removeBaseline(projectId: string, reportId: string) {
    return mutate<void>({ action: "remove-baseline", projectId, reportId });
  },
  recordExport(reportId: string, format: "json" | "markdown") { return mutate<void>({ action: "export", reportId, format }); },
};
