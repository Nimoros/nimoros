import { NextRequest, NextResponse } from "next/server";
import { isChannelKind } from "@/lib/notifications";
import { getNotificationStore } from "@/lib/server/notifications";
import { isRecord, readBytes, WorkspaceError } from "@/lib/server/http";
import { requireSameOrigin, requireWorkspace, workspaceHeaders as headers, workspaceFailure } from "@/lib/server/workspace-request";

export async function GET(request: NextRequest) {
  try { return NextResponse.json(await getNotificationStore().settings(await requireWorkspace(request)), { headers }); }
  catch (error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const workspace = await requireWorkspace(request);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new WorkspaceError("Send channel settings as JSON.", 415);
    const bytes = await readBytes(request, 8192, "Channel settings exceed the size limit.");
    let body: unknown;
    try { body = JSON.parse(bytes.toString()); } catch { throw new WorkspaceError("Send valid channel settings.", 400); }
    if (!isRecord(body)) throw new WorkspaceError("Choose a channel action.", 400);
    const store = getNotificationStore();
    if (body.action === "configure" && isChannelKind(body.channel) && body.confirm === true) await store.configure(workspace, body.channel, body.config);
    else if (body.action === "weekly" && typeof body.enabled === "boolean" && (!body.enabled || body.confirm === true)) await store.setWeeklyDigest(workspace, body.enabled);
    else if (body.action === "disconnect" && isChannelKind(body.channel)) await store.disconnect(workspace, body.channel);
    else if (body.action === "retry" && typeof body.id === "string" && /^[\da-f-]{36}$/.test(body.id)) await store.retry(workspace, body.id);
    else throw new WorkspaceError("Choose a valid channel action and confirm opt-in.", 400);
    return NextResponse.json(await store.settings(workspace), { headers });
  } catch (error) { return workspaceFailure(error); }
}
