// Test-server preload. Loaded by scripts/test-browser.mjs only. All remote
// requests are denied except the synthetic repository responses below.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const fixtures = process.env.NIMOROS_BROWSER_FIXTURES;
if (!fixtures) throw new Error("Missing disposable browser fixtures.");
const original = globalThis.fetch;
const owner = "example", repository = "market-reader-fixture";
const api = "/repos/" + owner + "/" + repository;
const revisions = new Map([["a".repeat(40), "v1.tgz"], ["b".repeat(40), "v11.tgz"]]);

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.protocol === "data:") return original(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : {}));
  if (headers.has("authorization") || url.protocol !== "https:" || (init?.method ?? "GET") !== "GET") return new Response(null, { status: 403 });
  if (url.hostname === "api.github.com" && url.pathname === api) {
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
