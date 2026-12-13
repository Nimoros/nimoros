import { safeSourcePath } from "../analysis/source";
import { isRecord, readBytes } from "./http";

const repository = "anthropics/skills";
const isHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);

async function request(path: string, signal: AbortSignal) {
  const response = await fetch(`https://api.github.com/repos/${repository}/${path}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "nimoros-explorer-directory" },
    signal,
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`GitHub returned HTTP ${response.status} for ${path}.`);
  }
  const bytes = await readBytes(response, 4 * 1024 * 1024, "GitHub directory response exceeded 4 MB.");
  const data: unknown = JSON.parse(bytes.toString());
  if (!isRecord(data)) throw new Error("GitHub directory response was invalid.");
  return data;
}

function indexSkills(entries: unknown[]) {
  const files = new Set<string>();
  const totals = new Map<string, { fileCount: number; totalBytes: number | null }>();
  const names: string[] = [];
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.path !== "string" || typeof entry.type !== "string" || typeof entry.mode !== "string") {
      throw new Error("Invalid Git tree entry.");
    }
    if (entry.type !== "blob" || (entry.mode !== "100644" && entry.mode !== "100755")) continue;
    const match = /^skills\/([^/]+)\/(.+)$/.exec(entry.path);
    if (!match) continue;
    const [, name, relative] = match;
    if (!safeSourcePath(entry.path) || !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(name) || files.has(entry.path)) {
      throw new Error("The Git tree contained an unsupported or duplicate skill path.");
    }
    files.add(entry.path);
    if (relative === "SKILL.md") names.push(name);

    // Count all regular files below the skill root, including nested resources.
    const stats = totals.get(name) ?? { fileCount: 0, totalBytes: 0 };
    stats.fileCount++;
    const size = entry.size;
    if (stats.totalBytes === null || typeof size !== "number" || size < 0 ||
      !Number.isSafeInteger(size) || !Number.isSafeInteger(stats.totalBytes + size)) {
      stats.totalBytes = null;
    } else {
      stats.totalBytes += size;
    }
    totals.set(name, stats);
  }
  if (!names.length) throw new Error("The Git tree contained no public skills.");
  return names.sort().map(name => ({ name, ...totals.get(name)! }));
}

/** Fetch only the public source index. The refresh command and Explore share the same checks. */
export async function fetchSkillIndex(ref = "main", signal = AbortSignal.timeout(8_000)) {
  if (ref !== "main" && !isHash(ref)) throw new Error("Pass main or a full 40-character commit SHA.");
  const head = await request(`commits/${ref}`, signal);
  const commit = head.sha;
  const treeHash = isRecord(head.commit) && isRecord(head.commit.tree) && head.commit.tree.sha;
  if (!isHash(commit) || !isHash(treeHash) || (ref !== "main" && commit !== ref)) {
    throw new Error("GitHub did not return the requested commit and tree.");
  }
  const tree = await request(`git/trees/${treeHash}?recursive=1`, signal);
  if (tree.sha !== treeHash || tree.truncated !== false || !Array.isArray(tree.tree)) {
    throw new Error("GitHub did not return a complete tree for the pinned revision.");
  }
  return { repository: `https://github.com/${repository}`, commit, skills: indexSkills(tree.tree) };
}
