import { NextRequest, NextResponse } from "next/server";
import { getInstalledStore } from "@/lib/server/installed-store";
import { deviceBearer } from "@/lib/server/installed-request";
import { getWorkspaceStore } from "@/lib/server/workspace-store";
import { isRecord, readBytes, WorkspaceError } from "@/lib/server/http";
import { workspaceFailure, workspaceHeaders } from "@/lib/server/workspace-request";

export async function POST(request: NextRequest) {
  try {
    const { workspace } = await getInstalledStore().verifyDeviceToken(deviceBearer(request));
    const bytes = await readBytes(request, 2048, "The manifest request is too large.");
    let input: unknown;
    try { input = JSON.parse(bytes.toString("utf8")); } catch { input = null; }
    if (!isRecord(input) || typeof input.reportId !== "string" || !/^inspection-[a-f0-9]{32}$/.test(input.reportId) ||
        typeof input.digest !== "string" || !/^[a-f0-9]{64}$/.test(input.digest)) {
      throw new WorkspaceError("Choose a repository report and a SHA-256 manifest.", 400);
    }
    const approval = await getWorkspaceStore().reviewedManifest(workspace, input.reportId, input.digest);
    return NextResponse.json({ approval }, { headers: workspaceHeaders });
  } catch (error) { return workspaceFailure(error); }
}
