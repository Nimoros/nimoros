import { NextRequest, NextResponse } from "next/server";
import { WorkspaceError } from "@/lib/server/http";
import { readInventoryRequest } from "@/lib/server/installed-request";
import { getInstalledStore } from "@/lib/server/installed-store";
import { requireSameOrigin, requireWorkspace, workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";

export async function GET(request: NextRequest) {
  try {
    return NextResponse.json(await getInstalledStore().list(await requireWorkspace(request)), { headers });
  } catch (error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const workspace = await requireWorkspace(request);
    const body = await readInventoryRequest(request);
    const store = getInstalledStore();
    if (body.action === "pair") return NextResponse.json(await store.createPairing(workspace), { headers });
    if (body.action === "import") await store.saveImport(workspace, body.inventory);
    else if (body.action === "revoke" && typeof body.deviceId === "string") await store.revoke(workspace, body.deviceId);
    else throw new WorkspaceError("Choose a valid inventory action.", 400);
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) { return workspaceFailure(error); }
}
