import { connection, NextRequest, NextResponse } from "next/server";
import { getSkillDirectory } from "@/lib/explorer-directory";
import { WorkspaceError, isRecord, readBytes } from "@/lib/server/http";
import { enforceLimit } from "@/lib/server/rate-limit";
import { parseSkillUpdate, SkillCommunityStore } from "@/lib/server/skill-community";
import { optionalWorkspace, requireSameOrigin, setWorkspaceCookie, workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";
import { getWorkspaceStore } from "@/lib/server/workspace-store";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const workspace = await optionalWorkspace(request);
    const preferences = workspace ? await new SkillCommunityStore().list(workspace) : {};
    return NextResponse.json({ preferences }, { headers });
  } catch (error) { return workspaceFailure(error); }
}

export async function PUT(request: NextRequest) {
  try {
    requireSameOrigin(request);
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      throw new WorkspaceError("Send a JSON bookmark or report.", 415);
    }
    const bytes = await readBytes(request, 2048, "Request is too large.");
    let data: unknown;
    try { data = JSON.parse(bytes.toString()); } catch { throw new WorkspaceError("Send valid JSON.", 400); }
    if (!isRecord(data) || typeof data.skill !== "string") throw new WorkspaceError("Choose a skill.", 400);
    const change = parseSkillUpdate(data);
    const previous = await optionalWorkspace(request);
    await enforceLimit(request, "community", previous);
    const { skill } = data;
    const { skills } = await getSkillDirectory();
    if (!skills.some(entry => entry.key === skill)) throw new WorkspaceError("This skill is no longer listed.", 404);
    if (!previous && !change.value) throw new WorkspaceError("Open your workspace before removing an item.", 401);
    if (!previous) await enforceLimit(request, "create");
    const workspace = previous ?? await getWorkspaceStore().workspace();
    const preferences = await new SkillCommunityStore().update(workspace, skill, change);
    const response = NextResponse.json({ preferences }, { headers });
    if (!previous) setWorkspaceCookie(request, response, workspace);
    return response;
  } catch (error) { return workspaceFailure(error); }
}
