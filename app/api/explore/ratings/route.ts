import { enforceLimit } from "@/lib/server/rate-limit";
import { connection, NextRequest, NextResponse } from "next/server";
import { getSkillDirectory } from "@/lib/explorer-directory";
import { WorkspaceError, isRecord, readBytes } from "@/lib/server/http";
import { getSkillRatingStore } from "@/lib/server/skill-ratings";
import { getWorkspaceStore } from "@/lib/server/workspace-store";
import {
  requireSameOrigin, requireWorkspace, setWorkspaceCookie, optionalWorkspace, workspaceFailure, workspaceHeaders as headers,
} from "@/lib/server/workspace-request";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const id = await optionalWorkspace(request);
    const { skills } = await getSkillDirectory();
    const ratings = await getSkillRatingStore().list(skills.map(s => s.key), id && /^[a-f0-9]{64}$/.test(id) ? id : undefined);
    return NextResponse.json({ ratings }, { headers });
  } catch (error) { return workspaceFailure(error); }
}

export async function PUT(request: NextRequest) {
  try {
    requireSameOrigin(request);
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      throw new WorkspaceError("Send a JSON rating.", 415);
    }
    const bytes = await readBytes(request, 2048, "Rating request is too large.");
    let data: unknown;
    try { data = JSON.parse(bytes.toString()); } catch { throw new WorkspaceError("Send valid JSON.", 400); }
    if (!isRecord(data) || typeof data.skill !== "string") throw new WorkspaceError("Choose a skill.", 400);
    const { skill, rating } = data;
    if (rating !== null && (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5)) {
      throw new WorkspaceError("Choose a whole number of stars from 1 to 5.", 400);
    }
    const { skills } = await getSkillDirectory();
    if (!skills.some(entry => entry.key === skill)) throw new WorkspaceError("This skill is no longer listed.", 404);

    // Only the first explicit vote can create a workspace. Browsing remains anonymous.
    const previous = await optionalWorkspace(request);
    await enforceLimit(request, "rating", previous);
    if (!previous && rating !== null) await enforceLimit(request, "create");
    const workspace = rating === null ? await requireWorkspace(request) : await getWorkspaceStore().workspace(previous);
    const result = await getSkillRatingStore().set(skill, workspace, rating);
    const response = NextResponse.json({ rating: result }, { headers });
    if (workspace !== previous) setWorkspaceCookie(request, response, workspace);
    return response;
  } catch (error) { return workspaceFailure(error); }
}
