import { NextResponse } from "next/server";
import { getGithubAppStore, verifyGitHubSignature } from "@/lib/server/github-app-store";
import { readBytes, WorkspaceError } from "@/lib/server/http";
import { workspaceFailure, workspaceHeaders as headers } from "@/lib/server/workspace-request";

export async function POST(request: Request) {
  try {
    const bytes = await readBytes(request,1024 * 1024,"GitHub delivery exceeds the 1 MiB limit.");
    verifyGitHubSignature(bytes,request.headers.get("x-hub-signature-256"),process.env.NIMOROS_GITHUB_WEBHOOK_SECRET);
    let body;
    try { body = JSON.parse(bytes.toString()); } catch { throw new WorkspaceError("Invalid signed JSON.",400); }
    return NextResponse.json(await getGithubAppStore().receive(request.headers.get("x-github-event") ?? "",request.headers.get("x-github-delivery") ?? "",body),{headers});
  } catch (error) { return workspaceFailure(error); }
}
