// Test-server preload. Loaded by scripts/test-browser.mjs only. All remote
// requests are denied except the synthetic repository responses below.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const fixtures = process.env.NIMOROS_BROWSER_FIXTURES;
if (!fixtures) throw new Error("Missing disposable browser fixtures.");
const original = globalThis.fetch;
const owner = "example", repository = "market-reader-fixture";
const api = "/repos/" + owner + "/" + repository;
const revisions = new Map([["a".repeat(40), "v1.tgz"], ["b".repeat(40), "v11.tgz"], ["c".repeat(40), "collection.tgz"]]);
const collections = [
  {
    source: "anthropics/skills", sha: "c".repeat(40), tree: "d".repeat(40), forks: 71,
    skills: [
      { scope: "skills/browser-reader", description: "Read a page transcript.", author: "Reader Team", installs: 863, size: 512 },
      { scope: "skills/browser-writer", description: "Compose a page transcript.", author: "Writer Team", installs: 97, size: 892 },
    ],
    files: [
      { type: "blob", mode: "100755", path: "skills/browser-reader/scripts/read.js", size: 1536 },
      { type: "blob", mode: "100644", path: "skills/no-entrypoint/README.md", size: 96 },
    ],
  },
  {
    source: "openai/skills", sha: "e".repeat(40), tree: "f".repeat(40), forks: 24,
    skills: [
      { scope: "skills/.curated/browser-canvas", description: "Draw a canvas for the reader.", author: "Canvas Team", installs: 671, size: 235 },
    ],
    files: [],
  },
];

function directoryResponse(url) {
  for (const { source, sha, tree, forks, skills, files } of collections) {
    const base = "https://api.github.com/repos/" + source;
    if (url.href === base) return Response.json({ full_name: source, forks_count: forks });
    if (url.href === base + "/commits/main") return Response.json({ sha, commit: { tree: { sha: tree } } });
    if (url.href === base + "/git/trees/" + tree + "?recursive=1") {
      const definitions = skills.map(({ scope, size }) => ({ type: "blob", mode: "100644", path: scope + "/SKILL.md", size }));
      return Response.json({ sha: tree, truncated: false, tree: [...definitions, ...files] });
    }
    if (url.origin === "https://raw.githubusercontent.com") {
      const entry = skills.find(skill => url.pathname === `/${source}/${sha}/${skill.scope}/SKILL.md`);
      if (entry) {
        const name = entry.scope.split("/").at(-1);
        return new Response(`---\nname: ${name}\ndescription: ${entry.description}\nmetadata:\n  author: ${entry.author}\n---\n`.padEnd(entry.size));
      }
    }
    if (url.origin === "https://skills.sh" && url.pathname === "/api/search" && url.searchParams.get("q") === source &&
        url.searchParams.get("owner") === source.split("/")[0] && url.searchParams.get("limit") === "100") {
      return Response.json({ skills: skills.map(({ scope, installs }) => {
        const name = scope.split("/").at(-1);
        return { source, id: source + "/" + name, skillId: name, name, installs };
      }) });
    }
  }
}

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.protocol === "data:") return original(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : {}));
  if (headers.has("authorization") || url.protocol !== "https:" || (init?.method ?? "GET") !== "GET") return new Response(null, { status: 403 });
  const listing = directoryResponse(url);
  if (listing) return listing;
  if (url.hostname === "api.github.com" && url.pathname === api) {
    // Allow the browser to leave Inspect while the request is still in progress.
    await new Promise(resolve => setTimeout(resolve, 800));
    return Response.json({ id: 111, private: false, visibility: "public", full_name: owner + "/" + repository, default_branch: "main" });
  }
  const revision = url.pathname.split("/").at(-1);
  const archive = revisions.get(revision);
  if (archive && url.hostname === "api.github.com" && url.pathname === api + "/commits/" + revision) return new Response(revision);
  if (archive && url.hostname === "api.github.com" && url.pathname === api + "/tarball/" + revision) {
    return new Response(null, { status: 302, headers: { Location: "https://codeload.github.com/" + owner + "/" + repository + "/" + revision } });
  }
  if (archive && url.hostname === "codeload.github.com" && url.pathname === "/" + owner + "/" + repository + "/" + revision) {
    return new Response(await readFile(join(fixtures, archive)));
  }
  return new Response(null, { status: 404 });
};
