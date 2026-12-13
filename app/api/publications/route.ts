import { enforceLimit } from "@/lib/server/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { getExplorerStore } from "@/lib/server/explorer-store";
import { isRecord, readBytes, WorkspaceError } from "@/lib/server/http";
import { requireSameOrigin, requireWorkspace, workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";

export async function GET(req:NextRequest) {
  try {
    return NextResponse.json(await getExplorerStore().ownership(await requireWorkspace(req),req.nextUrl.searchParams.get("reportId") ?? ""),{headers});
  } catch(error) { return workspaceFailure(error); }
}
export async function POST(req:NextRequest) {
  try {
    requireSameOrigin(req);
    const workspace=await requireWorkspace(req);
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json") throw new WorkspaceError("Send JSON.",415);
    const bytes=await readBytes(req,2048,"Publication action exceeds its limit.");
    let body;
    try { body=JSON.parse(bytes.toString()); } catch { throw new WorkspaceError("Invalid JSON.",400); }
    if (!isRecord(body)) throw new WorkspaceError("Invalid action.",400);
    if (body.action === "preview" || body.action === "publish") await enforceLimit(req,"publish",workspace);
    const store=getExplorerStore();
    if (body.action==="preview" && typeof body.reportId==="string") return NextResponse.json(await store.preview(workspace,body.reportId),{headers});
    if (body.action==="publish" && typeof body.token==="string") return NextResponse.json(await store.publish(workspace,body.token),{headers});
    if (body.action==="withdraw" && typeof body.id==="string") { await store.withdraw(workspace,body.id); return NextResponse.json({ok:true},{headers}); }
    throw new WorkspaceError("Invalid publication action.",400);
  } catch(error) { return workspaceFailure(error); }
}
