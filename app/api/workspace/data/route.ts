import { connection, NextRequest, NextResponse } from "next/server";
import { clearWorkspaceCookies, requireSameOrigin, requireWorkspace, workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";
import { getWorkspaceDatabase } from "@/lib/server/workspace-database";
import { deleteReport, deleteWorkspace, deletionContext, settings, setRetention } from "@/lib/server/data-retention";
import { isRecord, readBytes, WorkspaceError } from "@/lib/server/http";

export async function GET(request: NextRequest) {
  await connection();
  try { return NextResponse.json(await settings(getWorkspaceDatabase(),await requireWorkspace(request)),{headers}); }
  catch(error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const workspace = await requireWorkspace(request);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new WorkspaceError("Send JSON.",415);
    const raw = await readBytes(request,2048,"Request is too large.");
    let body;
    try { body = JSON.parse(raw.toString()); } catch { throw new WorkspaceError("Invalid JSON.",400); }
    if (!isRecord(body) || body.context !== deletionContext(workspace)) throw new WorkspaceError("Reload Settings to confirm the current workspace.",409);
    const db = getWorkspaceDatabase();
    if (body.action === "retention" && typeof body.days === "number") {
      return NextResponse.json(await db.transaction(workspace,true,tx=>setRetention(tx,workspace,body.days as number)),{headers});
    }
    if (body.confirm !== "DELETE") throw new WorkspaceError("Confirm deletion.",400);
    if (body.action === "report" && typeof body.id === "string" && /^[a-z\d-]{1,100}$/i.test(body.id)) {
      await deleteReport(db,workspace,body.id);
      return NextResponse.json({ok:true},{headers});
    }
    if (body.action !== "workspace") throw new WorkspaceError("Invalid request.",400);
    await deleteWorkspace(db,workspace);
    const result = NextResponse.json({ok:true},{headers});
    clearWorkspaceCookies(request,result,workspace);
    return result;
  } catch(error) { return workspaceFailure(error); }
}
