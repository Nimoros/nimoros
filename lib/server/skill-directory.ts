import { safeSourcePath } from "../analysis/source";
import { isRecord, readBytes } from "./http";
import { fetchDirectoryMetadata } from "./directory-metadata";
import { githubApiFetch } from "./github-quota";

// Fixed public roots only. Search terms and workspace data never go to the providers.
export const collections = {
  "anthropics/skills": "skills",
  "openai/skills": "skills/.curated",
  "vercel-labs/agent-skills": "skills",
  "vercel-labs/skills": "skills",
  "google-gemini/gemini-skills": "skills",
  "cloudflare/skills": "skills",
  "supabase/agent-skills": "skills",
  "expo/skills": "plugins/expo/skills",
} as const;
export type Collection = keyof typeof collections;
export const sources = Object.keys(collections) as Collection[];

const isHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const isCount = (value: unknown): value is number => typeof value === "number" && value >= 0 && Number.isSafeInteger(value);

async function request(url: string, signal: AbortSignal) {
  const options: RequestInit = {
    headers: { Accept: "application/json", "User-Agent": "nimoros-explorer-directory" },
    signal, redirect: "error", credentials: "omit",
  };
  const response = url.startsWith("https://api.github.com/") ? await githubApiFetch(url, options, true) : await fetch(url, options);
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Directory request returned HTTP ${response.status}.`);
  }
  const bytes = await readBytes(response, 4 * 1024 * 1024, "Directory response exceeded 4 MB.");
  const data: unknown = JSON.parse(bytes.toString());
  if (!isRecord(data)) throw new Error("Directory response was invalid.");
  return data;
}

function indexSkills(entries: unknown[], root: string) {
  const files = new Set<string>();
  const totals = new Map<string, { fileCount: number; totalBytes: number | null }>();
  const definitions = new Map<string, string | null>();
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.path !== "string" || typeof entry.type !== "string" || typeof entry.mode !== "string") {
      throw new Error("Invalid Git tree entry.");
    }
    if (entry.type !== "blob" || (entry.mode !== "100644" && entry.mode !== "100755")) continue;
    if (!entry.path.startsWith(root + "/")) continue;
    const match = /^([^/]+)\/(.+)$/.exec(entry.path.slice(root.length + 1));
    if (!match) continue;
    const [, name, relative] = match;
    if (!safeSourcePath(entry.path) || !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(name) || files.has(entry.path)) {
      throw new Error("The Git tree contained an unsupported or duplicate skill path.");
    }
    files.add(entry.path);
    if (relative === "SKILL.md") definitions.set(name, isHash(entry.sha) ? entry.sha : null);

    const stats = totals.get(name) ?? { fileCount: 0, totalBytes: 0 };
    stats.fileCount++;
    stats.totalBytes = stats.totalBytes !== null && isCount(entry.size) && isCount(stats.totalBytes + entry.size)
      ? stats.totalBytes + entry.size : null;
    totals.set(name, stats);
  }
  if (!definitions.size) throw new Error("The Git tree contained no public skills.");
  return [...definitions.keys()].sort().map(name => ({
    name, scope: `${root}/${name}`, blob: definitions.get(name)!, ...totals.get(name)!,
  }));
}

type Entry = ReturnType<typeof indexSkills>[number];
export type SkillCollection = {
  slug: string; repositoryId: number | null; commit: string; forks: number | null; checkedAt: string;
  skills: (Entry & { author: string | null; description: string | null; installs: number | null })[];
};

export async function fetchSkillIndex(ref = "main", signal = AbortSignal.timeout(8_000),
  slug: Collection = "anthropics/skills", saved?: SkillCollection) {
  if (ref !== "main" && !isHash(ref)) throw new Error("Pass main or a full 40-character commit SHA.");
  if (!sources.includes(slug)) throw new Error("Unknown collection.");
  const api = `https://api.github.com/repos/${slug}`;
  const head = await request(`${api}/commits/${ref}`, signal);
  const commit = head.sha;
  const treeHash = isRecord(head.commit) && isRecord(head.commit.tree) && head.commit.tree.sha;
  if (!isHash(commit) || !isHash(treeHash) || (ref !== "main" && commit !== ref)) {
    throw new Error("GitHub did not return the requested commit and tree.");
  }
  // Git commits are immutable. Never download an indexed tree twice.
  if (saved?.slug === slug && saved.commit === commit) return saved;
  const tree = await request(`${api}/git/trees/${treeHash}?recursive=1`, signal);
  if (tree.sha !== treeHash || tree.truncated !== false || !Array.isArray(tree.tree)) {
    throw new Error("GitHub did not return a complete tree for the pinned revision.");
  }
  return { slug, commit, skills: indexSkills(tree.tree, collections[slug]) };
}

async function getRepository(slug: Collection, signal: AbortSignal) {
  const data = await request(`https://api.github.com/repos/${slug}`, signal);
  if (typeof data.full_name !== "string" || data.full_name.toLowerCase() !== slug) return null;
  const { owner, organization } = data;
  // Never infer organization verification from a repository name, stored revision or author frontmatter.
  const publisherVerified = data.private === false && data.visibility === "public" &&
    isRecord(owner) && isRecord(organization) && owner.type === "Organization" && organization.type === "Organization" &&
    isCount(owner.id) && owner.id > 0 && owner.id === organization.id && typeof owner.login === "string" &&
    owner.login.toLowerCase() === slug.split("/")[0] && organization.login === owner.login && organization.is_verified === true;
  return {
    publisherVerified,
    id: data.private === false && data.visibility === "public" && data.default_branch === "main" &&
      isCount(data.id) && data.id > 0 ? data.id : null,
    forks: isCount(data.forks_count) ? data.forks_count : null,
  };
}

async function getInstalls(slug: Collection, signal: AbortSignal) {
  const params = new URLSearchParams({ q: slug, owner: slug.split("/")[0], limit: "100" });
  const data = await request(`https://skills.sh/api/search?${params}`, signal);
  const installs = new Map<string, number>();
  // This is a fuzzy search. Require an exact repository AND skill ID.
  if (Array.isArray(data.skills)) for (const item of data.skills) {
    if (isRecord(item) && item.source === slug && typeof item.skillId === "string" &&
        item.id === slug + "/" + item.skillId && isCount(item.installs)) {
      installs.set(item.skillId, item.installs);
    }
  }
  return installs;
}

export async function fetchCollection(slug: Collection, saved?: SkillCollection, ref = "main",
  signal = AbortSignal.timeout(8_000)) {
  const [index, repo, installs] = await Promise.all([
    fetchSkillIndex(ref, signal, slug, saved).catch(error => {
      if (saved?.slug === slug && ref === "main") return null;
      throw error;
    }),
    getRepository(slug, signal).catch(() => null),
    getInstalls(slug, signal).catch(() => null),
  ]);
  const forks = repo?.forks ?? null;
  if (!index && saved) {
    // GitHub and skills.sh have independent availability and quotas.
    const skills = saved.skills.map(skill => ({
      ...skill, installs: installs?.get(skill.name) ?? skill.installs,
    }));
    return { collection: { ...saved, skills, forks: forks ?? saved.forks }, savedRevision: true, publisherVerified: false };
  }
  if (!index) throw new Error("Missing GitHub revision.");
  // Reuse only descriptions tied to the same Git blob or exact commit.
  const prior = new Map(saved?.skills.map(entry => [entry.scope, entry]));
  const skills: SkillCollection["skills"] = [];
  for (let offset = 0; offset < index.skills.length; offset += 4) {
    const batch = index.skills.slice(offset, offset + 4);
    skills.push(...await Promise.all(batch.map(async entry => {
      const previous = prior.get(entry.scope);
      const unchanged = previous && previous.description && (saved?.commit === index.commit ||
        (entry.blob && entry.blob === previous.blob));
      const metadata = unchanged ? previous : await fetchDirectoryMetadata(
        `https://github.com/${slug}`, index.commit, entry.scope, signal,
      ).catch(() => null);
      const name = metadata?.name || entry.name;
      return {
        ...entry, name, author: metadata?.author ?? null, description: metadata?.description ?? null,
        installs: installs?.get(name) ?? null,
      };
    })));
  }
  const repositoryId = repo?.id ?? (saved?.commit === index.commit ? saved.repositoryId : null);
  const collection = { slug, repositoryId, commit: index.commit, checkedAt: new Date().toISOString(), forks, skills };
  return { collection, savedRevision: false, publisherVerified: Boolean(repo?.publisherVerified) };
}
