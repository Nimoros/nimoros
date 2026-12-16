import { gunzipSync } from "node:zlib";
import { entriesSync } from "tar";
import {
  decodeSource, documentLimit, fileLimit, ignoredDirectories, inferredLanguage, isCodeKind, listLimit, manifestLimit, otherSource,
  safeSourcePath, sensitivePath, sourceKind, sourceLimit, totalSourceLimit, type SourceFiles,
} from "../analysis/source";
import type { Project } from "../model";
import { parseInspectionSource, parseRepositoryInput, parseRepositoryScope } from "../repository";
import { isRecord, readBytes, WorkspaceError } from "./http";
import { archiveManifest } from "./archive-manifest";
import { githubApiFetch } from "./github-quota";
import directoryIndex from "../data/public-skill-directory.json";

const apiOrigin = "https://api.github.com";
const archiveOrigin = "https://codeload.github.com";
const archiveLimit = 16 * 1024 * 1024;
const expandedLimit = 48 * 1024 * 1024;
export type { SourceFile } from "../analysis/source";
export type RepositorySource = SourceFiles & { project: Project & { repository: string; ref: string }; revision: string; ref: string; requestedRef?: string; manifestDigest?: string };

async function githubRequest(url: string | URL, signal: AbortSignal, options: RequestInit = {}) {
  try {
    const init: RequestInit = { cache: "no-store", redirect: "error", ...options, signal };
    return new URL(url).origin === apiOrigin ? await githubApiFetch(url, init) : await fetch(url, init);
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    if (signal.aborted && signal.reason instanceof Error && signal.reason.name === "TimeoutError") {
      throw new WorkspaceError("GitHub took too long to respond. Try the inspection again.", 504);
    }
    if (signal.aborted) throw error;
    throw new WorkspaceError("Could not reach GitHub. Check the server connection and try again.", 502);
  }
}

function checkResponse(response: Response, missing: string) {
  if (response.ok) return;
  void response.body?.cancel().catch(() => undefined);
  if (response.status === 404 || response.status === 409) throw new WorkspaceError(missing, 404);
  if (response.status === 429 || response.headers.get("x-ratelimit-remaining") === "0") {
    throw new WorkspaceError("GitHub's API rate limit was reached. Try again after it resets.", 429);
  }
  if (response.status === 403) throw new WorkspaceError("GitHub denied access to this repository.", 403);
  throw new WorkspaceError("GitHub could not provide the repository contents. Try again.", 502);
}

export async function readRepositoryArchive(compressed: Buffer, scope = "", expectedRoot?: string): Promise<SourceFiles & { manifestDigest?: string }> {
  let expanded: Buffer;
  try {
    expanded = gunzipSync(compressed, { maxOutputLength: expandedLimit });
  } catch (error) {
    if (isRecord(error) && error.code === "ERR_BUFFER_TOO_LARGE") {
      throw new WorkspaceError("The expanded repository exceeds the 48 MB inspection limit.", 413);
    }
    throw new WorkspaceError("GitHub returned an invalid repository archive.", 502);
  }

  const files: SourceFiles["files"] = [];
  const unsupportedFiles: string[] = [];
  const limits: string[] = [];
  const paths = new Set<string>();
  let omitted = 0;
  let selectedBytes = 0;
  let selectedFiles = 0;
  const documents: NonNullable<SourceFiles["documents"]> = [];
  let documentCount = 0;
  let unsupported = 0;
  const metadata: Pick<SourceFiles, "manifest" | "skill" | "packageMetadata"> = {};
  const excludedFiles: string[] = [];
  let foundScope = !scope;
  let mismatchedRoot = false;
  const manifest = archiveManifest(scope);

  function skip(path: string) {
    unsupported++;
    if (unsupportedFiles.length < listLimit) unsupportedFiles.push(path);
  }

  try {
    // The gzip stream was already bounded above. Never extract the archive to disk.
    for (const entry of entriesSync(expanded, { strict: true, maxDecompressionRatio: 1 })) {
      const parts = entry.path.split("/");
      if (expectedRoot && parts[0] !== expectedRoot) {
        mismatchedRoot = true;
        continue;
      }
      let content: Uint8Array | undefined;
      const bytes = () => content ??= entry.bytes();
      manifest.observe(entry, bytes);
      const path = parts.slice(1).join("/").replace(/\/$/, "");
      if (!safeSourcePath(entry.path.replace(/\/$/, "")) || !safeSourcePath(path) ||
        (scope && path !== scope && !path.startsWith(scope + "/")) || paths.has(path)) {
        continue;
      }
      if (path !== scope || entry.type === "Directory") foundScope = true;
      const relative = scope ? path.slice(scope.length + 1) : path;
      const kind = sourceKind(relative);
      const excluded = sensitivePath(path) || path.split("/").some(part => ignoredDirectories.has(part));
      if (excluded) {
        if (excludedFiles.length < listLimit && (entry.type !== "Directory" || ignoredDirectories.has(relative.split("/").at(-1) ?? ""))) {
          excludedFiles.push(path);
        }
      } else if (kind === "document" && (documentCount >= documentLimit || entry.type !== "File" || entry.size > manifestLimit)) {
        continue;
      } else if (otherSource.test(path) || (kind && (entry.type !== "File" || entry.size > (isCodeKind(kind) ? sourceLimit : manifestLimit)))) {
        if (kind !== "probe") skip(path);
      } else if (kind) {
        if (isCodeKind(kind) && (selectedFiles >= fileLimit || selectedBytes + entry.size > totalSourceLimit)) omitted++;
        else {
          paths.add(path);
          if (kind === "document") documentCount++;
          if (isCodeKind(kind)) {
            selectedBytes += entry.size;
            selectedFiles++;
          }
          const selected = bytes();
          try {
            const text = decodeSource(selected);
            if (isCodeKind(kind)) {
              const language = kind === "probe" ? inferredLanguage(relative, text) : undefined;
              if (kind === "code" || language) {
                files.push({ path, text, ...(language ? { language } : {}) });
                continue;
              }
            } else if (kind === "document") documents.push({ path, text });
            else metadata[kind] = text;
          } catch {
            if (kind !== "probe") skip(path);
          }
          if (isCodeKind(kind)) { selectedFiles--; selectedBytes -= entry.size; }
        }
      }
    }
  } catch {
    throw new WorkspaceError("GitHub returned an invalid repository archive.", 502);
  }

  if (mismatchedRoot) throw new WorkspaceError("The archive does not match the requested commit.", 502);
  if (!foundScope) throw new WorkspaceError("This skill directory was not found at the selected commit.", 404);
  if (omitted) limits.push(`${omitted} supported files exceeded the ${fileLimit}-file or 10 MB cumulative source limit.`);
  if (unsupported > unsupportedFiles.length) limits.push(`${unsupported - unsupportedFiles.length} additional skipped files are outside the displayed list.`);
  files.sort((a, b) => a.path.localeCompare(b.path));
  unsupportedFiles.sort();
  return { files, unsupportedFiles, limits, scope, ...metadata, manifestDigest: manifest.digest(), ...(documents.length ? { documents } : {}), ...(excludedFiles.length ? { excludedFiles } : {}) };
}

async function repositoryDetails(value: string, reference: string, signal: AbortSignal, anonymous = false) {
  let input: ReturnType<typeof parseRepositoryInput>;
  try {
    input = parseRepositoryInput(value, reference);
  } catch (error) {
    throw new WorkspaceError(error instanceof Error ? error.message : "Enter a valid repository address.", 400);
  }
  const headers = new Headers({
    accept: "application/vnd.github+json",
    "user-agent": "NIMOROS repository inspection",
    "x-github-api-version": "2026-03-10",
  });
  if (!anonymous && process.env.GITHUB_TOKEN) headers.set("authorization", `Bearer ${process.env.GITHUB_TOKEN}`);

  const repoPath = `${apiOrigin}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repository)}`;
  const info = await githubRequest(repoPath, signal, { headers });
  checkResponse(info, "This public GitHub repository was not found.");
  const meta: unknown = JSON.parse((await readBytes(info, 256 * 1024, "The repository metadata is too large.")).toString());
  if (!isRecord(meta) || meta.private !== false || meta.visibility !== "public") {
    throw new WorkspaceError("Choose a public GitHub repository.", 400);
  }
  if (typeof meta.full_name !== "string" || typeof meta.default_branch !== "string" ||
    typeof meta.id !== "number" || !Number.isSafeInteger(meta.id) || meta.id <= 0) {
    throw new WorkspaceError("GitHub returned incomplete repository information.", 502);
  }
  const project = {
    id: `github-${meta.id}`,
    name: meta.full_name,
    description: typeof meta.description === "string" && meta.description.trim() ? meta.description.slice(0, 500) : "Public GitHub repository",
    repository: `https://github.com/${meta.full_name}`,
    ref: meta.default_branch,
  };
  return { repoPath, headers, project, ref: input.ref || project.ref };
}

export async function describeRepository(value: string, requestSignal: AbortSignal) {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(15_000)]);
  return (await repositoryDetails(value, "", signal)).project;
}

// The public directory already verified the repository ID, exact commit and
// skill folder. Fetch only that immutable archive, without an API token. Public
// sharing still verifies visibility and repository identity independently.
async function loadDirectorySkill(url: string, revision: string, scope: string, signal: AbortSignal): Promise<RepositorySource | null> {
  if (!scope || !/^[a-f0-9]{40}$/.test(revision)) return null;
  const saved = directoryIndex.collections.find(item => url === "https://github.com/" + item.slug);
  if (!saved) return null;
  let repositoryId: number | null | undefined;
  if (saved.commit === revision && saved.skills.some(skill => skill.scope === scope)) {
    repositoryId = saved.repositoryId;
  } else if (process.env.NEXT_RUNTIME === "nodejs") {
    // The standalone queue worker has no Next.js cache context. On a miss it
    // verifies the requested revision through GitHub instead.
    const { getSkillDirectory } = await import("../explorer-directory");
    const current = await getSkillDirectory();
    repositoryId = current.skills.find(skill => skill.repository === url && skill.commit === revision && skill.scope === scope)?.repositoryId;
  }
  if (!repositoryId) return null;
  const archive = await githubRequest(`${archiveOrigin}/${saved.slug}/tar.gz/${revision}`, signal, { credentials: "omit" });
  checkResponse(archive, "The public archive for this skill is unavailable.");
  const compressed = await readBytes(archive, archiveLimit, "The repository archive exceeds the 16 MB download limit.");
  const contents = await readRepositoryArchive(compressed, scope, saved.slug.split("/")[1] + "-" + revision);
  return {
    ...contents, revision, ref: revision, requestedRef: revision,
    project: {
      id: `github-${repositoryId}`, name: saved.slug, repository: url, ref: "main",
      description: "Public GitHub skill collection",
    },
  };
}

export async function loadRepository(value: string, reference: string, requestSignal: AbortSignal, directory = ""): Promise<RepositorySource> {
  let source;
  try { source = parseInspectionSource(value, reference, directory); }
  catch (error) { throw new WorkspaceError((error as Error).message, 400); }
  const { repository, ref, scope } = source;
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(25_000)]);
  const indexed = await loadDirectorySkill(repository, ref, scope, signal);
  if (indexed) return indexed;
  const revision = await resolvePinnedRepository(repository, ref, signal);
  return downloadRevision(revision, scope, signal, ref);
}

export async function resolvePinnedRepository(value: string, reference: string, requestSignal: AbortSignal, anonymous = false): Promise<ResolvedRevision> {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(20000)]);
  const { repoPath, headers, project, ref } = await repositoryDetails(value, reference, signal, anonymous);
  headers.set("accept", "application/vnd.github.sha");
  const commit = await githubRequest(`${repoPath}/commits/${encodeURIComponent(ref)}`, signal, { headers });
  checkResponse(commit, "GitHub could not find this branch, tag, or commit.");
  const commitBody = (await readBytes(commit, 2 * 1024 * 1024, "The commit response is too large.")).toString().trim();
  const revision = commitBody.startsWith("{") ? (JSON.parse(commitBody) as { sha?: string })?.sha : commitBody;
  if (typeof revision !== "string" || !/^[a-f0-9]{40}$/i.test(revision)) {
    throw new WorkspaceError("GitHub did not return a valid commit identifier.", 502);
  }
  if (/^[a-f0-9]{40}$/i.test(ref) && revision.toLowerCase() !== ref.toLowerCase()) {
    throw new WorkspaceError("GitHub returned a different commit than requested.", 502);
  }

  return { repository: project.repository, ref, revision, project };
}

export interface ResolvedRevision {
  repository: string; ref: string; revision: string; project: RepositorySource["project"];
}

export async function resolveWatchedRevision(repository: string, reference: string, channel: "branch" | "tag" | "release", requestSignal: AbortSignal): Promise<ResolvedRevision> {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(25000)]);
  const { repoPath, headers, project } = await repositoryDetails(repository, reference, signal);
  let ref = reference;
  if (channel === "release") {
    const release = await githubRequest(repoPath + "/releases/latest", signal, { headers });
    checkResponse(release, "No stable published release was found.");
    const meta: unknown = JSON.parse((await readBytes(release, 256 * 1024, "Release metadata exceeds the limit.")).toString());
    if (!isRecord(meta) || meta.draft !== false || meta.prerelease !== false || typeof meta.tag_name !== "string") throw new WorkspaceError("GitHub returned invalid release metadata.", 502);
    ref = parseRepositoryInput(repository, meta.tag_name).ref;
  }
  const name = ref.split("/").map(encodeURIComponent).join("/");
  const response = await githubRequest(repoPath + "/git/ref/" + (channel === "branch" ? "heads/" : "tags/") + name, signal, { headers });
  checkResponse(response, "GitHub could not find this tracked reference.");
  let current: unknown = JSON.parse((await readBytes(response, 128 * 1024, "Reference metadata exceeds the limit.")).toString());
  for (let depth = 0; depth < 5; depth++) {
    if (!isRecord(current) || !isRecord(current.object) || typeof current.object.sha !== "string" || !/^[a-f0-9]{40}$/.test(current.object.sha)) break;
    if (current.object.type === "commit") return { repository: project.repository, ref, revision: current.object.sha, project };
    if (current.object.type !== "tag") break;
    const tag = await githubRequest(repoPath + "/git/tags/" + current.object.sha, signal, { headers });
    checkResponse(tag, "GitHub could not resolve the tracked tag.");
    current = JSON.parse((await readBytes(tag, 128 * 1024, "Tag metadata exceeds the limit.")).toString());
  }
  throw new WorkspaceError("The tracked ref does not resolve to a supported commit.", 422);
}

export async function downloadRevision(resolved: ResolvedRevision, directory: string, requestSignal: AbortSignal, reference = resolved.ref, anonymous = false): Promise<RepositorySource> {
  const { project, ref, revision } = resolved;
  if (!/^[a-f0-9]{40}$/i.test(revision)) throw new WorkspaceError("Invalid pinned revision.", 400);
  const scope = parseRepositoryScope(directory);
  const { owner, repository } = parseRepositoryInput(resolved.repository, "");
  const repoPath = apiOrigin + "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repository);
  const headers = new Headers({ accept: "application/vnd.github+json", "user-agent": "NIMOROS repository inspection", "x-github-api-version": "2026-03-10" });
  if (!anonymous && process.env.GITHUB_TOKEN) headers.set("authorization", "Bearer " + process.env.GITHUB_TOKEN);
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(25000)]);
  const redirect = await githubRequest(`${repoPath}/tarball/${revision}`, signal, { headers, redirect: "manual" });
  const location = redirect.headers.get("location");
  if (redirect.status !== 302 || !location) {
    checkResponse(redirect, "The archive for this commit is unavailable.");
    throw new WorkspaceError("GitHub did not provide an archive link.", 502);
  }
  const archiveURL = new URL(location);
  void redirect.body?.cancel().catch(() => undefined);
  if (archiveURL.origin !== archiveOrigin || archiveURL.username || archiveURL.password) {
    throw new WorkspaceError("GitHub returned an unexpected archive address.", 502);
  }
  const archive = await githubRequest(archiveURL, signal);
  checkResponse(archive, "The archive for this commit is unavailable.");
  const contents = await readRepositoryArchive(await readBytes(archive, archiveLimit, "The repository archive exceeds the 16 MB download limit."), scope);
  return {
    ...contents,
    revision,
    ref,
    requestedRef: reference.trim(),
    project,
  };
}
