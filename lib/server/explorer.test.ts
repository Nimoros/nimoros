import assert from "node:assert/strict";
import { test } from "node:test";
import { resolvePinnedRepository } from "./github";
import { createWorkspaceDatabase } from "./workspace-database";
import { explorerContract } from "./explorer-contract";
import { readSkillDirectory } from "../explorer-directory";
import bundled from "../data/public-skill-directory.json";
import { fetchSkillIndex } from "./skill-directory";

test("public previews need independent acquisition and separate confirmation; exposed immutable snapshots withdraw from all anonymous lookups",async t=>{
  const db=createWorkspaceDatabase(":memory:"); t.after(()=>db.close()); await explorerContract(db);
});
test("public eligibility verifies repository metadata and exact commit with anonymous GitHub API requests",async t=>{
  const token=process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN="synthetic-forbidden-credential";
  t.after(()=>{ if(token===undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN=token; });
  const sha="c".repeat(40);
  let privateRepo=false;
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:RequestInfo, options?:RequestInit)=>{
    const url=String(input);
    assert.equal(new Headers(options?.headers).has("authorization"),false);
    calls.push(url);
    return url.endsWith(sha) ? new Response(sha) : Response.json({id:22,full_name:"fixture/repo",default_branch:"main",private:privateRepo,visibility:privateRepo?"private":"public"});
  });
  assert.equal((await resolvePinnedRepository("https://github.com/fixture/repo",sha,new AbortController().signal,true)).revision,sha);
  assert.ok(calls[1].endsWith("/commits/"+sha));
  privateRepo=true;
  await assert.rejects(resolvePinnedRepository("https://github.com/fixture/repo",sha,new AbortController().signal,true),{status:400});
});

const revision = "a".repeat(40);
const treeHash = "b".repeat(40);
const head = { sha: revision, commit: { tree: { sha: treeHash } } };
const blob = (path: string, size?: number, mode = "100644") => ({ type: "blob", path, size, mode });

test("the GitHub directory pins both links and counts regular files only in roots with a SKILL.md", async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo, init: RequestInit) => {
    assert.equal(new Headers(init.headers).has("authorization"), false);
    assert.equal(init.redirect, "error");
    assert.ok(init.signal);
    const url = String(input);
    if (url.startsWith("https://raw.githubusercontent.com/")) {
      assert.ok(url.includes(`/${revision}/skills/`));
      return new Response("---\ndescription: Read this skill.\nmetadata:\n  author: Team\n---");
    }
    if (url.startsWith("https://skills.sh/")) return Response.json({ skills: [
      { source: "wrong/skills", skillId: "alpha", id: "wrong/skills/alpha", installs: 1000 },
      { source: "anthropics/skills", skillId: "alpha", id: "anthropics/skills/alpha", installs: 0 },
      { source: "anthropics/skills", skillId: "beta", id: "anthropics/skills/beta", installs: -1 },
    ] });
    if (url.endsWith("/anthropics/skills")) return Response.json({ full_name: "anthropics/skills", forks_count: 10 });
    urls.push(url);
    if (url.endsWith("/commits/main")) return Response.json(head);
    return Response.json({ sha: treeHash, truncated: false, tree: [
      blob("skills/beta/images/file.png"),
      blob("skills/beta/SKILL.md", 6),
      blob("skills/alpha/SKILL.md", 5),
      blob("skills/alpha/bin/run.sh", 12, "100755"),
      blob("skills/alpha/link", 1, "120000"),
      blob("skills/other/inner/SKILL.md", 30),
      blob("skills/link/SKILL.md", 1, "120000"),
      blob("examples/demo/SKILL.md", 18),
    ] });
  });
  const directory = await readSkillDirectory(["anthropics/skills"]);
  assert.deepEqual(urls, [
    "https://api.github.com/repos/anthropics/skills/commits/main",
    `https://api.github.com/repos/anthropics/skills/git/trees/${treeHash}?recursive=1`,
  ]);
  assert.deepEqual(directory.saved, []);
  assert.equal(directory.skills[0].commit, revision);
  assert.deepEqual(directory.skills.map(s => s.installs), [0, null]);
  assert.equal(directory.skills[0].forks, 10);
  assert.equal(directory.skills[0].author, "Team");
  assert.equal(directory.skills[0].description, "Read this skill.");
  assert.deepEqual(directory.skills.map(s => [s.name, s.fileCount, s.totalBytes]), [["alpha", 2, 17], ["beta", 2, null]]);
  const skill = directory.skills[0];
  assert.equal(skill.sourceUrl, `https://github.com/anthropics/skills/blob/${revision}/skills/alpha/SKILL.md`);
  const inspect = new URL(skill.inspectHref, "https://example.com");
  assert.equal(inspect.pathname, "/app/inspect");
  assert.deepEqual(Object.fromEntries(inspect.searchParams), {
    repository: "https://github.com/anthropics/skills", ref: revision, scope: "skills/alpha",
  });
});

test("the directory marks a saved revision on upstream failure and rejects unsafe or incomplete updates", async t => {
  const file = blob("skills/one/SKILL.md", 20);
  const valid = { sha: treeHash, truncated: false, tree: [file] };
  let tree = new Response(null, { status: 503 });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo) =>
    String(input).includes("/commits/") ? Response.json(head) : tree);
  const saved = await readSkillDirectory(["anthropics/skills", "openai/skills"]);
  assert.deepEqual(saved.saved, ["anthropics/skills", "openai/skills"]);
  assert.ok(saved.skills.length);
  assert.equal(saved.skills.length, bundled.collections.filter(c => saved.saved.some(slug => slug === c.slug)).flatMap(c => c.skills).length);
  assert.ok(saved.skills.every(skill => skill.sourceUrl.includes(`/blob/${skill.commit}/`)));
  assert.equal(new Set(saved.skills.map(skill => skill.key)).size, saved.skills.length);
  await assert.rejects(fetchSkillIndex("../other"), /full 40-character commit/);
  await assert.rejects(fetchSkillIndex("d".repeat(40)), /requested commit/);
  for (const invalid of [
    { ...valid, sha: "c".repeat(40) }, { ...valid, truncated: true }, { ...valid, tree: [] },
    { ...valid, tree: [file, file] }, { ...valid, tree: [file, blob("skills/../SKILL.md")] },
    { ...valid, tree: [file, blob("skills/one/../file.txt")] }, { ...valid, tree: [file, { path: "skills/one/data" }] },
  ]) {
    tree = Response.json(invalid);
    await assert.rejects(fetchSkillIndex());
  }
});

test("an unchanged commit reuses its verified files and a GitHub outage still allows exact skill installs to refresh", async t => {
  const saved = bundled.collections.find(c => c.slug === "supabase/agent-skills")!;
  const name = saved.skills[0].name;
  const calls: string[] = [];
  let offline = false;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("https://skills.sh/api/search?")) return Response.json({ skills: [
      { source: saved.slug, skillId: name, id: saved.slug + "/" + name, installs: 512 },
    ] });
    if (offline) return new Response(null, { status: 503 });
    if (url.endsWith("/commits/main")) return Response.json({ ...head, sha: saved.commit });
    return Response.json({ full_name: saved.slug, forks_count: 22 });
  });
  const live = await readSkillDirectory(["supabase/agent-skills"]);
  assert.deepEqual(live.saved, []);
  assert.equal(live.skills[0].description, saved.skills[0].description);
  assert.equal(live.skills[0].repositoryId, saved.repositoryId);
  assert.equal(live.skills[0].forks, 22);
  assert.equal(calls.length, 3);
  offline = true;
  const fallback = await readSkillDirectory(["supabase/agent-skills"]);
  assert.deepEqual(fallback.saved, [saved.slug]);
  assert.equal(fallback.skills[0].installs, 512);
  assert.equal(fallback.skills[0].forks, saved.forks);
});
