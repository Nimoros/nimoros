import { NextRequest, NextResponse } from "next/server";
import { WorkspaceError } from "@/lib/server/http";
import { deviceBearer, readInventoryRequest } from "@/lib/server/installed-request";
import { getInstalledStore } from "@/lib/server/installed-store";
import { requireSameOrigin, workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const body = await readInventoryRequest(request);
    const store = getInstalledStore();
    if (body.action === "pair") return NextResponse.json(await store.pair(body.code), { headers });
    const token = deviceBearer(request);
    if (body.action === "sync") await store.sync(token, body.inventory);
    else if (body.action === "disconnect") {
      const { workspace, deviceId } = await store.verifyDeviceToken(token);
      await store.revoke(workspace, deviceId);
    } else if (body.action === "status") {
      const { deviceId } = await store.verifyDeviceToken(token);
      return NextResponse.json({ deviceId }, { headers });
    } else throw new WorkspaceError("Choose a valid device action.", 400);
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) { return workspaceFailure(error); }
}
