import assert from "node:assert/strict";
import { test } from "node:test";
import { resolvePinnedRepository } from "./github";
import { createWorkspaceDatabase } from "./workspace-database";
import { explorerContract } from "./explorer-contract";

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
