import { NextRequest, NextResponse } from "next/server";
import { isRecord, readBytes, WorkspaceError } from "@/lib/server/http";
import { getMonitorStore } from "@/lib/server/monitor-store";
import { requireSameOrigin, requireWorkspace, workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";

export async function GET(request: NextRequest) {
  try { return NextResponse.json(await getMonitorStore().list(await requireWorkspace(request)), { headers }); }
  catch (error) { return workspaceFailure(error); }
}
export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const workspace = await requireWorkspace(request);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new WorkspaceError("Send JSON.", 415);
    const bytes = await readBytes(request, 8192, "Monitoring action is too large.");
    let args: unknown;
    try { args = JSON.parse(bytes.toString()); } catch { throw new WorkspaceError("Invalid JSON action.", 400); }
    if (!isRecord(args)) throw new WorkspaceError("Invalid monitoring action.", 400);
    const store = getMonitorStore();
    await store.mutate(workspace, args);
    return NextResponse.json(await store.list(workspace), { headers });
  } catch (error) { return workspaceFailure(error); }
}
