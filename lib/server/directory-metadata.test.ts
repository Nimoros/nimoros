import assert from "node:assert/strict";
import { test } from "node:test";
import { sourceLimit } from "../analysis/source";
import { fetchDirectoryMetadata, parseDirectoryMetadata } from "./directory-metadata";

test("directory metadata reads declared aliases, author and folded multilingual descriptions", () => {
  const markdown = [
    "\uFEFF---",
    "name: vercel-react-best-practices",
    "description: >-",
    "  Review component designs.",
    "  日本語でも利用できます。",
    "metadata:",
    "  version: 1",
    "  author: 'Erin O''Shea' # maintained by the team",
    "---",
    "author: ignored body",
  ].join("\r\n");
  assert.deepEqual(parseDirectoryMetadata(markdown), {
    name: "vercel-react-best-practices",
    description: "Review component designs. 日本語でも利用できます。",
    author: "Erin O'Shea",
  });
  const literal = "---\ndescription: |\n  Markdown\n  # headings\n  and links\nauthor: Ada # comment\n---";
  assert.equal(parseDirectoryMetadata(literal).description, "Markdown # headings and links");
  assert.equal(parseDirectoryMetadata(literal).author, "Ada");
  const nested = "---\nmetadata:\n  author: >\n    Ada\n    Lovelace\n  version: 1\n---";
  assert.equal(parseDirectoryMetadata(nested).author, "Ada Lovelace");
});

test("directory text normalizes escaped strings and omits missing, invalid and unrelated fields", () => {
  const markdown = [
    "---",
    'description: "Support #1: \\"help\\"\\n users." # notes',
    "author: Ana\u202e Maria",
    "metadata:",
    "  author: someone else",
    "---",
  ].join("\n");
  assert.deepEqual(parseDirectoryMetadata(markdown), { name: null, description: 'Support #1: "help" users.', author: "Ana Maria" });
  for (const input of [
    "description: missing header", "---\nauthor: missing end", "---\nauthor: *alias\ndescription: !tag ref\n---",
    "---\nother:\n  author: unrelated\nmetadata:\n  links:\n    author: nested\n---\nname: body",
    "---\ndescription: \"unclosed\nauthor: [items]\n---",
    "---\nauthor:\n  name: structured\n  url: https://example.org\n---",
  ]) assert.deepEqual(parseDirectoryMetadata(input), { name: null, description: null, author: null });
  const long = parseDirectoryMetadata("---\ndescription: " + "🙂".repeat(1100) + "\n---");
  assert.equal(long.description, "🙂".repeat(1023) + "…");
});

const repository = "https://github.com/example/skills";
const commit = "a".repeat(40);

test("directory metadata fetches only public pinned SKILL.md documents", async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    urls.push(url);
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.equal(new Headers(init.headers).has("authorization"), false);
    assert.ok(init.signal);
    return new Response("---\ndescription: Sample\n---");
  });
  for (const [source, revision, scope] of [
    ["https://example.com/user/repo", commit, "skills/demo"], [repository, "main", ""],
    [repository, commit, "../other"], [repository, commit, "/root"],
  ]) await assert.rejects(fetchDirectoryMetadata(source, revision, scope));
  assert.equal(urls.length, 0);
  assert.equal((await fetchDirectoryMetadata(repository, commit, "skills/.curated/demo #1")).description, "Sample");
  await fetchDirectoryMetadata(repository, commit, "");
  assert.deepEqual(urls, [
    `https://raw.githubusercontent.com/example/skills/${commit}/skills/.curated/demo%20%231/SKILL.md`,
    `https://raw.githubusercontent.com/example/skills/${commit}/SKILL.md`,
  ]);
});

test("directory metadata rejects failed, oversized and non-text responses", async t => {
  let response = new Response(null, { status: 404 });
  t.mock.method(globalThis, "fetch", async () => response);
  await assert.rejects(fetchDirectoryMetadata(repository, commit, ""), /404/);
  response = new Response("a".repeat(sourceLimit + 1));
  await assert.rejects(fetchDirectoryMetadata(repository, commit, ""), /size limit/);
  response = new Response("a\0b");
  await assert.rejects(fetchDirectoryMetadata(repository, commit, ""), /Binary file/);
});
