import { connection, NextRequest, NextResponse } from "next/server";
import type { ExplorerFilters } from "@/lib/explorer";
import { getExplorerStore } from "@/lib/server/explorer-store";
import { WorkspaceError } from "@/lib/server/http";
import { workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const params=request.nextUrl.searchParams, store=getExplorerStore();
    if (params.has("before") || params.has("after")) {
      const pair=await store.compare(params.get("before") ?? "",params.get("after") ?? "");
      if (!pair) throw new WorkspaceError("Published comparison unavailable.",404);
      return NextResponse.json(pair,{headers});
    }
    if (params.has("id")) {
      const record=await store.detail(params.get("id") ?? "");
      if (!record) throw new WorkspaceError("Published snapshot unavailable.",404);
      return NextResponse.json(record,{headers});
    }
    const filters:ExplorerFilters={};
    for (const key of ["q","repository","permission","credential","domain","severity","since","coverage","page"] as const) {
      const value=params.get(key); if(value) filters[key]=value;
    }
    return NextResponse.json(await store.search(filters),{headers});
  } catch(error) { return workspaceFailure(error); }
}
