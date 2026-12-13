import { enforceLimit } from "@/lib/server/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { configuredAnalyst, explainReport } from "@/lib/server/analyst";
import { readBytes, WorkspaceError } from "@/lib/server/http";
import { requireSameOrigin, requireWorkspace, workspaceFailure, workspaceHeaders } from "@/lib/server/workspace-request";
import { getWorkspaceStore } from "@/lib/server/workspace-store";

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const workspace = await requireWorkspace(request);
    await enforceLimit(request, "analyst", workspace);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new WorkspaceError("Send the analyst request as JSON.", 415);
    const bytes = await readBytes(request, 4096, "Analyst request is too large.");
    let data: unknown;
    try { data = JSON.parse(bytes.toString("utf8")); } catch { throw new WorkspaceError("Invalid analyst request.", 400); }
    const store = getWorkspaceStore();
    const result = await explainReport(workspace, data, (owner, id) => store.report(owner, id), configuredAnalyst(), request.signal);
    return NextResponse.json(result, { headers: workspaceHeaders });
  } catch (error) { return workspaceFailure(error); }
}
