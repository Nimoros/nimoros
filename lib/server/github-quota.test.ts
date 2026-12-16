import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSync } from "tar";
import { createGitHubApiClient, retryTime } from "./github-quota";
import { loadRepository } from "./github";
import bundled from "../data/public-skill-directory.json";

test("a depleted GitHub quota pauses anonymous requests, including concurrent directory refreshes", async t => {
  const client = createGitHubApiClient();
  const reset = Math.floor(Date.now() / 1000) + 120;
  const headers = new Headers({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) });
  const request = t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    if (new Headers(options.headers).has("authorization")) return Response.json({});
    return new Response(null, { status: 403, headers });
  });
  const url = "https://api.github.com/repos/owner/skills";
  const errors = await Promise.allSettled(Array.from({ length: 8 }, () => client(url, {}, true)));
  assert.ok(errors.every(item => item.status === "rejected" && item.reason.status === 429 &&
    item.reason.message.includes(new Date(reset * 1000).toISOString())));
  await assert.rejects(client(url, {}), { status: 429 });
  assert.equal(request.mock.callCount(), 1);
  assert.ok((await client(url, { headers: { authorization: "Bearer test-only" } })).ok);
  headers.set("retry-after", "30");
  assert.equal(retryTime(headers, 1000), 31000);
  headers.set("retry-after", "Wed, 21 Oct 2015 07:28:00 GMT");
  assert.equal(retryTime(headers, 1000), Date.parse("2015-10-21T07:28:00Z"));
});

test("a low GitHub budget pauses directory refreshes while keeping inspections available", async t => {
  const client = createGitHubApiClient();
  const url = "https://api.github.com/repos/owner/skills";
  t.mock.method(globalThis, "fetch", async () => Response.json({}, { headers: {
    "x-ratelimit-remaining": "10", "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 30),
  } }));
  assert.ok((await client(url, {}, true)).ok);
  await assert.rejects(client(url, {}, true), { status: 429 });
  assert.ok((await client(url, {})).ok);
});

test("a verified directory pin uses only its public commit archive and rejects a mismatched root", async t => {
  const dir = mkdtempSync(join(tmpdir(), "nimoros-directory-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = bundled.collections.find(c => c.slug === "supabase/agent-skills")!;
  const scope = repo.skills[0].scope;
  const root = "agent-skills-" + repo.commit;
  const makeArchive = (prefix: string) => {
    mkdirSync(join(dir, prefix, scope), { recursive: true });
    writeFileSync(join(dir, prefix, scope, "SKILL.md"), "Skill instructions");
    const file = join(dir, prefix + ".tar.gz");
    createSync({ cwd: dir, file, gzip: true }, [prefix]);
    return new Uint8Array(readFileSync(file));
  };
  let archive = makeArchive(root);
  const requests = t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(String(url), "https://codeload.github.com/" + repo.slug + "/tar.gz/" + repo.commit);
    assert.equal(options.redirect, "error");
    assert.equal(new Headers(options.headers).has("authorization"), false);
    return new Response(archive);
  });
  const inspect = () => loadRepository("https://github.com/" + repo.slug, repo.commit, AbortSignal.timeout(2000), scope);
  const result = await inspect();
  assert.equal(requests.mock.callCount(), 1);
  assert.equal(result.project.id, "github-" + repo.repositoryId);
  assert.equal(result.revision, repo.commit);
  assert.equal(result.skill, "Skill instructions");
  archive = makeArchive("agent-skills-other");
  await assert.rejects(inspect(), /does not match the requested commit/);
});

test("the standalone worker verifies an unlisted commit without refreshing the Next.js directory", async t => {
  const slug = "vercel-labs/skills";
  const api = "https://api.github.com/repos/" + slug;
  const ref = "1".repeat(40);
  const url = `https://github.com/${slug}/tree/${ref}/skills/find-skills`;
  const requested: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL) => {
    const address = String(input);
    requested.push(address);
    if (address === api) return Response.json({ id: 123, private: false, visibility: "public", full_name: slug, default_branch: "main" });
    if (address === api + "/commits/" + ref) return new Response("2".repeat(40));
    throw new Error("Unexpected request");
  });
  await assert.rejects(loadRepository(url, "", AbortSignal.timeout(2000)), /different commit/);
  assert.deepEqual(requested, [api, api + "/commits/" + ref]);
});
