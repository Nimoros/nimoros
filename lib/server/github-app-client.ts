import { createSign } from "node:crypto";
import { parseRepositoryInput } from "../repository";
import { readBytes, WorkspaceError, isRecord } from "./http";
import { readRepositoryArchive } from "./github";
import type { GitHubBinding } from "../github-app";
import { addedLinesFromPatch, type CiResult } from "../ci";

export function githubConfiguration() {
  const { NIMOROS_GITHUB_APP_ID: id, NIMOROS_GITHUB_PRIVATE_KEY: key, NIMOROS_GITHUB_WEBHOOK_SECRET: secret, NIMOROS_GITHUB_APP_SLUG: slug } = process.env;
  return { configured: !!(id && /^\d+$/.test(id) && key && secret && Buffer.byteLength(secret) >= 32 && slug && /^[a-z\d-]+$/.test(slug)),
    installUrl: slug && /^[a-z\d-]+$/.test(slug) ? "https://github.com/apps/" + slug + "/installations/new" : null };
}
export function appJwt() {
  if (!githubConfiguration().configured) throw new WorkspaceError("GitHub App credentials are incomplete.", 503);
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iat: now - 60, exp: now + 540, iss: process.env.NIMOROS_GITHUB_APP_ID })).toString("base64url");
  const value = header + "." + payload;
  try {
    return value + "." + createSign("RSA-SHA256").update(value).end().sign(process.env.NIMOROS_GITHUB_PRIVATE_KEY!.replace(/\\n/g, "\n")).toString("base64url");
  } catch { throw new WorkspaceError("GitHub App private key is invalid.", 503); }
}
const origin = "https://api.github.com";
const prefix = (repository: string) => {
  const input = parseRepositoryInput("https://github.com/" + repository, "");
  return "/repos/" + encodeURIComponent(input.owner) + "/" + encodeURIComponent(input.repository);
};
async function api(path: string, token: string, options: RequestInit = {}) {
  const response = await fetch(origin + path, {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000), ...options,
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "NIMOROS GitHub App",
      "content-type": "application/json", authorization: "Bearer " + token, ...options.headers },
  }).catch(() => { throw new WorkspaceError("Could not reach the GitHub API.", 502); });
  if (!response.ok && !(response.status === 302 && options.redirect === "manual")) {
    await response.body?.cancel();
    throw new WorkspaceError("GitHub request failed (HTTP " + response.status + ").", response.status);
  }
  return response;
}
async function json(path: string, token: string, options?: RequestInit) {
  const response = await api(path, token, options);
  return JSON.parse((await readBytes(response, 2 * 1024 * 1024, "GitHub metadata exceeds its limit.")).toString());
}
async function tokenFor(installation: number, repository: string | number, writable: boolean) {
  const body = { ...(typeof repository === "number" ? { repository_ids: [repository] } : { repositories: [repository.split("/")[1]] }),
    permissions: { contents: "read", pull_requests: "read", ...(writable ? { checks: "write" } : {}) } };
  const result = await json("/app/installations/" + installation + "/access_tokens", appJwt(), { method: "POST", body: JSON.stringify(body) });
  if (typeof result.token !== "string" || !result.token) throw new WorkspaceError("No installation token was issued.", 403);
  return result.token as string;
}
export async function verifyRepositoryInstallation(installation: number, repository: string) {
  const path = prefix(repository);
  const installed = await json(path + "/installation", appJwt());
  if (installed.id !== installation || installed.suspended_at) throw new WorkspaceError("Repository and installation do not match.", 403);
  const token = await tokenFor(installation, repository, false);
  const meta = await json(path, token);
  if (typeof meta.full_name !== "string" || meta.full_name.toLowerCase() !== repository.toLowerCase() || !Number.isSafeInteger(meta.id) || meta.id <= 0) throw new WorkspaceError("GitHub did not verify this repository.", 403);
  return { repository: meta.full_name as string, repositoryId: Number(meta.id) };
}
export async function openAppSession(binding: GitHubBinding) {
  const path = prefix(binding.repository);
  const token = await tokenFor(binding.installation, binding.repositoryId, true);
  return {
    async head(number: number) {
      const pr = await json(path + "/pulls/" + number, token);
      if (pr.base?.repo?.id !== binding.repositoryId || pr.number !== number || typeof pr.head?.sha !== "string" ||
        !/^[a-f\d]{40}$/.test(pr.head.sha) || typeof pr.base?.sha !== "string" || !/^[a-f\d]{40}$/.test(pr.base.sha)) throw new WorkspaceError("Unverified pull request identity.", 422);
      return { head: String(pr.head.sha), base: String(pr.base.sha), open: pr.state === "open" };
    },
    async policy(base: string) {
      const response = await api(path + "/contents/" + binding.policyPath.split("/").map(encodeURIComponent).join("/") + "?ref=" + base,
        token, { headers: { accept: "application/vnd.github.raw+json" } });
      return (await readBytes(response, 128 * 1024, "Trusted policy is too large.")).toString("utf8");
    },
    async archive(sha: string) {
      const redirect = await api(path + "/tarball/" + sha, token, { redirect: "manual" });
      const location = redirect.headers.get("location");
      await redirect.body?.cancel();
      if (!location || redirect.status !== 302) throw new WorkspaceError("GitHub did not return a pinned archive.", 502);
      const url = new URL(location);
      if (url.origin !== "https://codeload.github.com" || url.username || url.password) throw new WorkspaceError("Invalid GitHub archive origin.", 502);
      const archive = await fetch(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20000) });
      if (!archive.ok) { await archive.body?.cancel(); throw new WorkspaceError("GitHub archive could not be acquired.", 502); }
      return readRepositoryArchive(await readBytes(archive, 16 * 1024 * 1024, "Pinned archive exceeds 16 MiB."), binding.scope);
    },
    async changed(number: number) {
      // Omitted/truncated patches simply yield no inline annotations for those lines.
      const result: Record<string, number[]> = Object.create(null);
      for (let page = 1; page <= 3; page++) {
        const files = await json(path + "/pulls/" + number + "/files?per_page=100&page=" + page, token);
        if (!Array.isArray(files)) throw new WorkspaceError("Invalid pull request change list.", 502);
        for (const file of files) {
          if (!isRecord(file) || typeof file.filename !== "string" || typeof file.patch !== "string" || file.patch.length > 128000) continue;
          result[file.filename] = addedLinesFromPatch(file.patch);
        }
        if (files.length < 100) break;
      }
      return result;
    },
    async report(head: string, externalId: string, result: Pick<CiResult, "conclusion" | "summary" | "annotations">) {
      // Reuse this app's existing check for the same immutable head on retry.
      const list = await json(path + "/commits/" + head + "/check-runs?check_name=NIMOROS%20skill%20review&filter=all&per_page=100", token);
      const prior = Array.isArray(list.check_runs) && list.check_runs.find((run: Record<string, unknown>) => run.external_id === externalId && isRecord(run.app) && String(run.app.id) === process.env.NIMOROS_GITHUB_APP_ID);
      if (prior?.status === "completed" && prior.conclusion === result.conclusion && Number.isSafeInteger(prior.id) && prior.id > 0) {
        return "https://github.com/" + binding.repository + "/runs/" + Number(prior.id);
      }
      const payload = { name: "NIMOROS skill review", external_id: externalId, status: "completed", conclusion: result.conclusion,
        completed_at: new Date().toISOString(), output: { title: "NIMOROS skill review", summary: result.summary.slice(0, 60000),
          annotations: result.annotations.slice(0, 50) } };
      const check = prior ? await json(path + "/check-runs/" + Number(prior.id), token, { method: "PATCH", body: JSON.stringify(payload) }) :
        await json(path + "/check-runs", token, { method: "POST", body: JSON.stringify({ ...payload, head_sha: head }) });
      if (!Number.isSafeInteger(check.id) || check.id <= 0) throw new WorkspaceError("GitHub did not record the check.", 502);
      return "https://github.com/" + binding.repository + "/runs/" + Number(check.id);
    },
  };
}
