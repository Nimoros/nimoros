import { NextRequest, NextResponse } from "next/server";
import { getGithubAppStore } from "@/lib/server/github-app-store";
import { isRecord, readBytes, WorkspaceError } from "@/lib/server/http";
import { requireSameOrigin, requireWorkspace, workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";

export async function GET(request: NextRequest) {
  try { return NextResponse.json(await getGithubAppStore().list(await requireWorkspace(request)), { headers }); }
  catch (error) { return workspaceFailure(error); }
}
export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const workspace = await requireWorkspace(request);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new WorkspaceError("Send JSON.",415);
    const bytes = await readBytes(request,8192,"GitHub App configuration is too large.");
    let body;
    try { body = JSON.parse(bytes.toString()); } catch { throw new WorkspaceError("Invalid JSON.",400); }
    if (!isRecord(body)) throw new WorkspaceError("Invalid settings.",400);
    const store = getGithubAppStore();
    if (body.action === "code") return NextResponse.json(await store.code(workspace),{ headers });
    await store.settings(workspace,body);
    return NextResponse.json({ ok:true },{ headers });
  } catch (error) { return workspaceFailure(error); }
}
