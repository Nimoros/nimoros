import { connection, NextRequest, NextResponse } from "next/server";
import { ready } from "@/lib/server/readiness";
import { getWorkspaceDatabase } from "@/lib/server/workspace-database";

export async function GET(request: NextRequest) {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  if (!request.nextUrl.searchParams.has("ready")) return NextResponse.json({ status: "alive" }, { headers });
  try {
    const workers = (process.env.NIMOROS_REQUIRED_WORKERS ?? "").split(",").map(s=>s.trim()).filter(Boolean);
    const version = process.env.NIMOROS_RELEASE_SHA ?? "";
    const release = /^[a-f0-9]{40}$/.test(version) ? version : undefined;
    if (await ready(getWorkspaceDatabase(),workers)) return NextResponse.json({ status: "ready", release }, { headers });
  } catch { /* Do not expose internal service details via an unauthenticated health check. */ }
  return NextResponse.json({ status: "unavailable" }, { headers, status: 503 });
}
