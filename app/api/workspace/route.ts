import { enforceLimit } from "@/lib/server/rate-limit";
import { activeJob } from "@/lib/workspace";
import { reportPageSize } from "@/lib/workspace-index";
import { after, connection, NextRequest, NextResponse } from "next/server";
import { parseRepositoryInput, parseRepositoryScope } from "@/lib/repository";
import { describeRepository, loadRepository } from "@/lib/server/github";
import { isRecord, readBytes, WorkspaceError } from "@/lib/server/http";
import { cancelInspection, processInspection } from "@/lib/server/jobs";
import { sampleReports } from "@/lib/server/samples";
import { runInspectionWorker } from "@/lib/server/worker";
import { getWorkspaceStore } from "@/lib/server/workspace-store";
import { setWorkspaceCookie, requireSameOrigin, requireWorkspace, optionalWorkspace, workspaceFailure as failure, workspaceHeaders as headers } from "@/lib/server/workspace-request";

const activeInspections = new Set<string>();

function identifier(value: unknown): value is string {
  return typeof value === "string" && /^[a-z\d-]{1,100}$/i.test(value);
}

export async function GET(request: NextRequest) {
  await connection();
  try {
    const previous = await optionalWorkspace(request);
    const reportId = request.nextUrl.searchParams.get("report");
    if (reportId !== null) {
      const report = previous && /^[a-f0-9]{64}$/.test(previous) && identifier(reportId) ? await getWorkspaceStore().report(previous, reportId) : undefined;
      if (!report) throw new WorkspaceError("This report could not be found in this workspace.", 404);
      return NextResponse.json({ report }, { headers });
    }
    const sample = request.nextUrl.searchParams.get("sample");
    if (sample) {
      const reports = await sampleReports(sample);
      if (!reports.length) throw new WorkspaceError("Sample collection not found.", 404);
      return NextResponse.json({ reports }, { headers });
    }
    const store = getWorkspaceStore();
    const jobId = request.nextUrl.searchParams.get("job");
    if (jobId) {
      if (!previous || !(await store.hasWorkspace(previous))) throw new WorkspaceError("Open your workspace before checking jobs.", 401);
      const job = identifier(jobId) ? await store.job(previous, jobId) : undefined;
      if (!job) throw new WorkspaceError("Inspection job not found.", 404);
      if (job.status === "queued" || (activeJob(job.status) && Date.now() - Date.parse(job.updatedAt) >= 60_000)) {
        after(() => processInspection(previous, jobId));
      }
      return NextResponse.json({ job }, { headers });
    }
    const query = request.nextUrl.searchParams;
    if (query.get("view") === "reports") {
      if (!previous) throw new WorkspaceError("Open the workspace to read reports.", 401);
      const page = await store.reportPage(previous, query.get("scope") ?? "", query.get("after") ?? "",
        Number(query.get("limit") ?? reportPageSize));
      return NextResponse.json(page, { headers });
    }
    if (!previous) await enforceLimit(request, "create");
    const id = await store.workspace(previous);
    const payload = query.get("view") === "index"
      ? await store.index(id, query.get("since"))
      : { workspace: await store.snapshot(id) };
    const response = NextResponse.json(payload, { headers });
    if (previous !== id) setWorkspaceCookie(request, response, id);
    return response;
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      throw new WorkspaceError("Send a JSON workspace request.", 415);
    }
    const id = await requireWorkspace(request);
    const store = getWorkspaceStore();

    const bytes = await readBytes(request, 4 * 1024 * 1024 + 1024, "The workspace request is too large.");
    let input: unknown;
    try { input = JSON.parse(bytes.toString()); } catch { throw new WorkspaceError("Send valid JSON.", 400); }
    if (!isRecord(input)) throw new WorkspaceError("Send a valid workspace action.", 400);

    if (["inspect", "queue-inspection", "create-project", "import"].includes(String(input.action))) {
      await enforceLimit(request, "scan", id);
    }
    let result: unknown;
    switch (input.action) {
      case "inspect": {
        if (typeof input.repository !== "string" || input.repository.length > 512 || typeof input.ref !== "string" || input.ref.length > 255) {
          throw new WorkspaceError("Enter a repository URL and a valid branch, tag, or commit.", 400);
        }
        if (activeInspections.has(id) || activeInspections.size >= 3) {
          throw new WorkspaceError("Another inspection is running. Try again when it finishes.", 429);
        }
        activeInspections.add(id);
        try {
          const source = await loadRepository(input.repository, input.ref, request.signal);
          const scan = await runInspectionWorker(source, request.signal);
          result = await store.saveInspection(id, source, scan);
        } finally {
          activeInspections.delete(id);
        }
        break;
      }
      case "queue-inspection": {
        if (!identifier(input.requestKey) || typeof input.repository !== "string" || input.repository.length > 512 ||
          typeof input.ref !== "string" || input.ref.length > 255 || typeof input.scope !== "string" || input.scope.length > 256 ||
          (input.policyVersion !== undefined && (typeof input.policyVersion !== "number" || !Number.isSafeInteger(input.policyVersion) || input.policyVersion < 1))) {
          throw new WorkspaceError("Enter a repository, valid reference, and optional relative skill directory.", 400);
        }
        let scope: string;
        try { parseRepositoryInput(input.repository, input.ref); scope = parseRepositoryScope(input.scope); }
        catch (error) { throw new WorkspaceError((error as Error).message, 400); }
        const job = await store.enqueue(id, input.requestKey, { repository: input.repository.trim(), ref: input.ref.trim(), scope, policyVersion: input.policyVersion });
        after(() => processInspection(id, job.id));
        result = job;
        break;
      }
      case "cancel-inspection":
        if (!identifier(input.jobId)) throw new WorkspaceError("Choose an inspection job.", 400);
        result = await cancelInspection(id, input.jobId);
        break;
      case "import":
        if (typeof input.json !== "string") throw new WorkspaceError("Choose a JSON report to import.", 400);
        result = await store.importReport(id, input.json);
        break;
      case "create-project":
        if (typeof input.repository !== "string" || input.repository.length > 512) throw new WorkspaceError("Enter a public GitHub repository URL.", 400);
        result = await store.createProject(id, await describeRepository(input.repository, request.signal));
        break;
      case "update-project":
        if (!identifier(input.projectId) || typeof input.name !== "string" || typeof input.description !== "string" || typeof input.archived !== "boolean") {
          throw new WorkspaceError("Enter valid project details.", 400);
        }
        result = await store.updateProject(id, input.projectId, input.name, input.description, input.archived);
        break;
      case "policy":
        if (!identifier(input.projectId)) throw new WorkspaceError("Choose a valid project.", 400);
        result = await store.savePolicy(id, input.projectId, input.policy);
        break;
      case "decision":
        if (!identifier(input.reportId)) throw new WorkspaceError("Choose a valid report.", 400);
        if (input.findingId !== undefined && !identifier(input.findingId)) throw new WorkspaceError("Choose a valid finding.", 400);
        await store.saveDecision(id, input.reportId, input.decision, input.findingId);
        break;
      case "settings":
        result = await store.saveSettings(id, input.settings);
        break;
      case "save-comparison":
        if (!identifier(input.beforeId) || !identifier(input.afterId)) throw new WorkspaceError("Choose two valid reports.", 400);
        result = await store.saveComparison(id, input.beforeId, input.afterId);
        break;
      case "set-baseline":
        if (!identifier(input.projectId) || !identifier(input.reportId) || (input.expectedReportId !== null && !identifier(input.expectedReportId))) {
          throw new WorkspaceError("Choose a project, a saved report, and its current baseline.", 400);
        }
        result = await store.setBaseline(id, input.projectId, input.reportId, input.expectedReportId);
        break;
      case "remove-baseline":
        if (!identifier(input.projectId) || !identifier(input.reportId)) throw new WorkspaceError("Choose the saved baseline to remove.", 400);
        await store.removeBaseline(id, input.projectId, input.reportId);
        break;
      case "export":
        if (!identifier(input.reportId) || (input.format !== "json" && input.format !== "markdown")) throw new WorkspaceError("Choose a report and export format.", 400);
        await store.recordExport(id, input.reportId, input.format);
        break;
      case "migrate-legacy":
        if (!Array.isArray(input.snapshots) || input.snapshots.length > 2 || !input.snapshots.every(raw => typeof raw === "string" && raw.length <= 512 * 1024)) {
          throw new WorkspaceError("The historical workspace data is invalid.", 400);
        }
        result = await store.migrateLegacy(id, input.snapshots);
        break;
      default:
        throw new WorkspaceError("Choose a supported workspace action.", 400);
    }
    const payload = request.nextUrl.searchParams.get("view") === "index"
      ? await store.index(id)
      : { workspace: await store.snapshot(id) };
    return NextResponse.json({ ...payload, result }, { headers });
  } catch (error) {
    return failure(error);
  }
}
