import { connection, NextRequest, NextResponse } from "next/server";
import { AccountStore } from "@/lib/server/auth";
import { isRecord, readBytes, WorkspaceError } from "@/lib/server/http";
import { enforceLimit } from "@/lib/server/rate-limit";
import { authConfig, authProviders, startSignIn } from "@/lib/server/supabase-auth";
import { getWorkspaceDatabase } from "@/lib/server/workspace-database";
import {
  authCookie, protocol, requireSameOrigin, setPrivateCookie, workspaceCookie,
  workspaceFailure, workspaceHeaders as headers,
} from "@/lib/server/workspace-request";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const accounts = new AccountStore(getWorkspaceDatabase());
    const current = await accounts.session(request.cookies.get(authCookie(request, "session"))?.value);
    const guest = await accounts.guest(request.cookies.get(workspaceCookie)?.value);
    if (current) return NextResponse.json({ signedIn: true, separateGuest: !!guest, expiresAt: current.expiresAt }, { headers });
    const config = authConfig(protocol(request) + "//" + request.headers.get("host"));
    const providers = config && guest ? await authProviders(config) : null;
    return NextResponse.json({ signedIn: false, providers }, { headers });
  } catch (error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      throw new WorkspaceError("Send a JSON request.", 415);
    }
    const bytes = await readBytes(request, 1024, "Sign-in request is too large.");
    let input: unknown;
    try { input = JSON.parse(bytes.toString()); } catch { input = null; }
    if (!isRecord(input)) throw new WorkspaceError("Choose a sign-in method.", 400);
    const accounts = new AccountStore(getWorkspaceDatabase());
    const session = authCookie(request, "session");
    const token = request.cookies.get(session)?.value;
    const attempt = authCookie(request, "signin");
    if (input.action === "sign-out") {
      await accounts.signOut(token, input.everywhere === true);
      const response = NextResponse.json({ signedIn: false }, { headers });
      setPrivateCookie(request, response, session);
      setPrivateCookie(request, response, attempt);
      return response;
    }
    const guest = await accounts.guest(request.cookies.get(workspaceCookie)?.value);
    if (!guest || await accounts.session(token)) throw new WorkspaceError("Open your guest workspace to sign in.", 409);
    if (input.action !== "sign-in" || input.claim !== true) throw new WorkspaceError("Confirm workspace linking.", 400);
    const config = authConfig(protocol(request) + "//" + request.headers.get("host"));
    if (!config) throw new WorkspaceError("Sign-in is unavailable on this site.", 503);
    await enforceLimit(request, "auth", guest);
    const { nonce, url } = await startSignIn(config, guest, input.provider, input.email);
    const response = NextResponse.json(url ? { url } : { sent: true }, { headers });
    setPrivateCookie(request, response, attempt, nonce, 15 * 60);
    return response;
  } catch (error) { return workspaceFailure(error); }
}
