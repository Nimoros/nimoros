import { loadRepository } from "./github";
import { WorkspaceError } from "./http";
import { runInspectionWorker } from "./worker";
import { getWorkspaceStore } from "./workspace-store";

const running = new Map<string, AbortController>();
const maxWorkers = 3;

export async function processInspection(workspace: string, id: string) {
  const key = workspace + ":" + id;
  if (running.size >= maxWorkers || running.has(key)) return;
  const controller = new AbortController();
  running.set(key, controller);
  try {
    const store = getWorkspaceStore();
    const job = await store.transitionJob(workspace, id, "queued", "fetching");
    if (!job) return;
    try {
      const source = await loadRepository(job.repository, job.ref, controller.signal, job.scope);
      if (!(await store.transitionJob(workspace, id, "fetching", "parsing"))) return;
      const scan = await runInspectionWorker(source, controller.signal);
      if (!(await store.transitionJob(workspace, id, "parsing", "evaluating"))) return;
      if (!(await store.transitionJob(workspace, id, "evaluating", "generating"))) return;
      await store.finishJob(workspace, id, source, scan);
    } catch (error) {
      await store.stopJob(workspace, id, "failed", error instanceof WorkspaceError ? error.message : "The inspection could not finish. Try it again.");
    }
  } catch {
    // A later poll can claim a queued job or recover a stale one after the database is reachable.
    console.error("Could not update the inspection job in the workspace database.");
  } finally {
    running.delete(key);
  }
}

export async function cancelInspection(workspace: string, id: string) {
  const job = await getWorkspaceStore().stopJob(workspace, id, "cancelled");
  if (job.status === "cancelled") running.get(workspace + ":" + id)?.abort();
  return job;
}
