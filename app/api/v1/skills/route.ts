import { connection, NextRequest, NextResponse } from "next/server";
import { DeveloperKeys } from "@/lib/server/developer-keys";
import { getWorkspaceDatabase } from "@/lib/server/workspace-database";
import { getSkillDirectory } from "@/lib/explorer-directory";
import { getSkillRatingStore } from "@/lib/server/skill-ratings";
import { workspaceFailure, workspaceHeaders } from "@/lib/server/workspace-request";
import { enforceLimit } from "@/lib/server/rate-limit";
import { WorkspaceError } from "@/lib/server/http";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const workspace = await new DeveloperKeys(getWorkspaceDatabase()).verify(request.headers.get("authorization"));
    await enforceLimit(request,"api",workspace);
    const params = request.nextUrl.searchParams;
    const query = (params.get("q") ?? "").trim().toLowerCase();
    const page = Number(params.get("page") ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || query.length > 160) throw new WorkspaceError("Invalid search or page number.",400);
    const { skills } = await getSkillDirectory();
    const matches = skills.filter(s=>[s.key,s.name,s.description,s.author].some(v=>v?.toLowerCase().includes(query)));
    const pageSize = 20;
    const selected = matches.slice((page-1)*pageSize,page*pageSize);
    const ratings = await getSkillRatingStore().list(selected.map(s=>s.key));
    const items = selected.map(s=>({
      key:s.key, name:s.name, description:s.description, author:s.author, repository:s.repository, source:s.sourceUrl,
      commit:s.commit, checkedAt:s.checkedAt, savedRevision:s.savedRevision, repositoryForks:s.forks, installs:s.installs,
      rating:{average:ratings[s.key].average,count:ratings[s.key].count},
    }));
    return NextResponse.json({ page, pageSize, total:matches.length, items }, { headers: workspaceHeaders });
  } catch (error) { return workspaceFailure(error); }
}
