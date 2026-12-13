import { NextRequest, NextResponse } from "next/server";
import postgres from "postgres";
import { WorkspaceError } from "./http";
import { getWorkspaceStore } from "./workspace-store";

export const workspaceCookie = "flowmead_workspace";
export const workspaceHeaders = { "Cache-Control": "private, no-store" };

export function protocol(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  return forwarded === "https" || request.nextUrl.protocol === "https:" ? "https:" : "http:";
}

export function setWorkspaceCookie(request: NextRequest, response: NextResponse, id: string) {
  response.cookies.set(workspaceCookie, id, {
    httpOnly: true, sameSite: "lax", secure: protocol(request) === "https:", path: "/", maxAge: 60 * 60 * 24 * 365,
  });
}

export function requireSameOrigin(request: NextRequest) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin") return;
  if (site !== "cross-site" && site !== "same-site") {
    const origin = request.headers.get("origin");
    if (!origin) return;
    const host = request.headers.get("host");
    if (host) {
      try {
        if (origin === new URL(`${protocol(request)}//${host}`).origin) return;
      } catch { /* An invalid host cannot identify the workspace origin. */ }
    }
  }
  throw new WorkspaceError("Use the workspace to make this request.", 403);
}

export async function requireWorkspace(request: NextRequest) {
  const id = request.cookies.get(workspaceCookie)?.value;
  if (!id || !/^[a-f0-9]{64}$/.test(id)) throw new WorkspaceError("Open the workspace before making changes.", 401);
  if (!(await getWorkspaceStore().hasWorkspace(id))) throw new WorkspaceError("Reload the workspace before making changes.", 401);
  return id;
}

export function workspaceFailure(error: unknown) {
  if (error instanceof WorkspaceError) return NextResponse.json({ error: error.message }, { status: error.status, headers: workspaceHeaders });
  if (error instanceof Error && error.name === "TimeoutError") {
    return NextResponse.json({ error: "The inspection timed out. Try again." }, { status: 504, headers: workspaceHeaders });
  }
  // Never log the database error message, SQL or parameters. The SQLSTATE is sufficient for diagnosis.
  if (error instanceof postgres.PostgresError && /^[A-Z0-9]{5}$/.test(error.code)) {
    console.error("Workspace request failed PostgresError", error.code,
      error.code === "42P01" ? "Missing relation. Run npm run db:check to identify missing tables." : "");
  } else {
    console.error("Workspace request failed", error instanceof Error ? error.name : "Unknown error");
  }
  return NextResponse.json({ error: "The workspace request failed. Try again." }, { status: 500, headers: workspaceHeaders });
}
