import { connection, NextRequest, NextResponse } from "next/server";
import { AccountStore } from "@/lib/server/auth";
import { isRecord, readBytes, WorkspaceError } from "@/lib/server/http";
import { enforceLimit } from "@/lib/server/rate-limit";
import { TeamStore } from "@/lib/server/team";
import { getWorkspaceDatabase } from "@/lib/server/workspace-database";
import { authCookie, requireSameOrigin, workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";

async function team(request: NextRequest) {
  const db = getWorkspaceDatabase();
  const session = await new AccountStore(db).session(request.cookies.get(authCookie(request, "session"))?.value);
  if (!session) throw new WorkspaceError("Sign in to access a team.", 401);
  return { workspace: session.workspace, store: new TeamStore(db) };
}

export async function GET(request: NextRequest) {
  await connection();
  try {
    const { workspace, store } = await team(request);
    const query = request.nextUrl.searchParams;
    const id = query.get("id");
    const report = query.get("report");
    const result = !id ? await store.list(workspace)
      : report ? await store.detail(workspace, id, report)
      : await store.reports(workspace, id, Number(query.get("page") ?? 1));
    return NextResponse.json(result, { headers });
  } catch (error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const { workspace, store } = await team(request);
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      throw new WorkspaceError("Send a JSON team request.", 415);
    }
    await enforceLimit(request, "community", workspace);
    const bytes = await readBytes(request, 32768, "Team request is too large.");
    let input: unknown;
    try { input = JSON.parse(bytes.toString()); } catch { input = null; }
    if (!isRecord(input)) throw new WorkspaceError("Choose a team action.", 400);
    if (input.action === "invite" && input.confirm === true) {
      return NextResponse.json(await store.invite(workspace, input.label, input.role), { headers });
    }
    if (input.action === "join" && input.confirm === true) await store.join(workspace, input.code);
    else if (input.action === "review" && isRecord(input.review)) await store.review(workspace, input.review);
    else await store.change(workspace, input.action, input.id, input.role);
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) { return workspaceFailure(error); }
}
