import { connection, NextRequest, NextResponse } from "next/server";
import { AccountStore } from "@/lib/server/auth";
import { DeveloperKeys } from "@/lib/server/developer-keys";
import { getWorkspaceDatabase } from "@/lib/server/workspace-database";
import { authCookie, requireWorkspace, requireSameOrigin, workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";
import { enforceLimit } from "@/lib/server/rate-limit";
import { WorkspaceError } from "@/lib/server/http";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const workspace = await requireWorkspace(request);
    return NextResponse.json(await new DeveloperKeys(getWorkspaceDatabase()).list(workspace),{headers});
  } catch (error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    if (request.headers.get("x-nimoros-action") !== "key") throw new WorkspaceError("Confirm API key action.",400);
    const session = await new AccountStore(getWorkspaceDatabase()).session(request.cookies.get(authCookie(request,"session"))?.value);
    if (!session) throw new WorkspaceError("Sign in to manage API keys.",403);
    const workspace = session.workspace;
    const keys = new DeveloperKeys(getWorkspaceDatabase());
    const id = request.nextUrl.searchParams.get("revoke");
    if (id !== null) {
      if (!/^[0-9a-f]{16}$/.test(id)) throw new WorkspaceError("Select an API key.",400);
      await keys.revoke(workspace,id);
      return NextResponse.json({ok:true},{headers});
    }
    await enforceLimit(request,"community",workspace);
    return NextResponse.json({token:await keys.create(workspace)},{headers});
  } catch (error) { return workspaceFailure(error); }
}
