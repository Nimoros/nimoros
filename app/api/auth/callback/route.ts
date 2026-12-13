import { NextRequest, NextResponse } from "next/server";
import { AccountStore, sessionSeconds } from "@/lib/server/auth";
import { authConfig, verifySignIn } from "@/lib/server/supabase-auth";
import { getWorkspaceDatabase } from "@/lib/server/workspace-database";
import {
  authCookie, protocol, setPrivateCookie, workspaceCookie, workspaceHeaders,
} from "@/lib/server/workspace-request";

export async function GET(request: NextRequest) {
  const config = authConfig(protocol(request) + "//" + request.headers.get("host"));
  const headers = { ...workspaceHeaders, "Referrer-Policy": "no-referrer" };
  if (!config) return new NextResponse("Sign-in is unavailable on this site.", { status: 400, headers });
  const signin = authCookie(request, "signin");
  const session = authCookie(request, "session");
  const redirect = (status: "connected" | "failed") => NextResponse.redirect(
    new URL("/app/settings?account=" + status + "#account", config.site), { status: 303, headers },
  );
  try {
    const accounts = new AccountStore(getWorkspaceDatabase());
    const guest = await accounts.guest(request.cookies.get(workspaceCookie)?.value);
    if (!guest || await accounts.session(request.cookies.get(session)?.value)) return redirect("failed");
    const identity = await verifySignIn(config, guest, request.cookies.get(signin)?.value, request.nextUrl.searchParams.get("code"));
    const result = await accounts.signIn(guest, identity);
    const response = redirect("connected");
    setPrivateCookie(request, response, session, result.token, sessionSeconds);
    setPrivateCookie(request, response, signin);
    if (result.claimedGuest) setPrivateCookie(request, response, workspaceCookie);
    return response;
  } catch {
    // Never put provider errors, tokens or authorization codes in a redirect.
    return redirect("failed");
  }
}
