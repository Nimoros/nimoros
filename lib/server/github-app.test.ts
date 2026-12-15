import assert from "node:assert/strict";
import { createHmac, createVerify, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readLocalSource } from "../analysis/local";
import { type CiResult } from "../ci";
import { appJwt, openAppSession, verifyRepositoryInstallation } from "./github-app-client";
import { GithubAppStore, verifyGitHubSignature } from "./github-app-store";
import { WorkspaceError } from "./http";
import { scanRepository } from "./scan";
import { WorkspaceStore } from "./workspace-store";
import { createWorkspaceDatabase } from "./workspace-database";
import type { GitHubBinding } from "../github-app";

const hex = (c: string) => c.repeat(40);
const base = hex("1"), first = hex("2"), next = hex("3");
const fixtureBinding: GitHubBinding = { id: "binding-test", repositoryId: 88, installation: 7, repository: "fixture/reader", scope: "", enabled: true, policyPath: ".nimoros/policy.json", failOnReview: true, failOnPartial: true };

test("GitHub signatures compare exact request bytes and generated app JWTs verify against the configured RSA public key", t => {
  const body = Buffer.from('{"number":1}'), secret = "synthetic-webhook-secret".repeat(2);
  const valid = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  verifyGitHubSignature(body,valid,secret);
  assert.throws(() => verifyGitHubSignature(Buffer.concat([body,Buffer.from(" ")]),valid,secret), { status:401 });
  assert.throws(() => verifyGitHubSignature(body,null,secret), { status:401 });
  const key = generateKeyPairSync("rsa", { modulusLength:2048 });
  const old = { id:process.env.NIMOROS_GITHUB_APP_ID, key:process.env.NIMOROS_GITHUB_PRIVATE_KEY, slug:process.env.NIMOROS_GITHUB_APP_SLUG, secret:process.env.NIMOROS_GITHUB_WEBHOOK_SECRET };
  Object.assign(process.env,{ NIMOROS_GITHUB_APP_ID:"777",NIMOROS_GITHUB_APP_SLUG:"fixture-app",NIMOROS_GITHUB_PRIVATE_KEY:key.privateKey.export({type:"pkcs8",format:"pem"}),NIMOROS_GITHUB_WEBHOOK_SECRET:secret });
  t.after(() => {
    for (const [name,value] of Object.entries({ NIMOROS_GITHUB_APP_ID:old.id,NIMOROS_GITHUB_PRIVATE_KEY:old.key,NIMOROS_GITHUB_APP_SLUG:old.slug,NIMOROS_GITHUB_WEBHOOK_SECRET:old.secret })) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });
  const [header,payload,signature] = appJwt().split(".");
  assert.ok(createVerify("RSA-SHA256").update(header + "." + payload).end().verify(key.publicKey,Buffer.from(signature,"base64url")));
  const claims = JSON.parse(Buffer.from(payload,"base64url").toString());
  assert.equal(claims.iss,"777"); assert.ok(claims.exp - claims.iat <= 600);
});

test("fork events verify workspace binding, single-use codes, delivery replay and immutable head/base decisions", async t => {
  const db = createWorkspaceDatabase(":memory:"); t.after(() => db.close());
  const workspaces = new WorkspaceStore(db);
  const owner = await workspaces.workspace(), other = await workspaces.workspace();
  let now = Date.now();
  let remoteHead = first;
  let denyReport = false;
  let failAnalysis = false;
  let denyInstall = false;
  const policyRequests: string[] = [];
  const publications: {head:string; result:Pick<CiResult,"conclusion"|"summary"|"annotations">}[] = [];
  const before = readLocalSource("samples/market-reader/v1"), candidate = readLocalSource("samples/market-reader/v1.1");
  const policy = readFileSync("samples/market-reader/policy.json","utf8");
  const fake = {
    verify: async (id:number,repository:string) => { if (denyInstall || id !== 7 || repository !== "fixture/reader") throw new WorkspaceError("Unauthorized",403); return { repository, repositoryId:88 }; },
    open: async () => ({
      head:async () => ({head:remoteHead,base,open:true}),
      policy:async (sha:string) => { policyRequests.push(sha); return policy; },
      archive:async (sha:string) => {
        if (failAnalysis) throw new Error("simulated archive error");
        // Candidate metadata could change a policy file. Policy comes separately from base.
        return sha === base ? before : { ...candidate, documents:[{path:".nimoros/policy.json",text:'{"operations":{}}'}] };
      },
      changed:async () => ({"skill.ts":Array.from({length:60},(_,n)=>n+1)}),
      report:async (head:string,_id:string,result:Pick<CiResult,"conclusion"|"summary"|"annotations">) => {
        if (denyReport) throw new WorkspaceError("Fixture insufficient permissions.",403);
        publications.push({head,result}); return "https://github.com/fixture/reader/runs/123";
      },
    }),
    scan: async (source:typeof before) => scanRepository(source),
  };
  const store = new GithubAppStore(db,()=>now,fake);
  const expired = await store.code(owner); now += 11*60000;
  await assert.rejects(store.bind(expired.code,7,"fixture/reader"),{status:401});
  const grant = await store.code(owner);
  denyInstall = true; await assert.rejects(store.bind(grant.code,7,"fixture/reader"),{status:403}); denyInstall = false;
  const binding = await store.bind(grant.code,7,"fixture/reader");
  await assert.rejects(store.bind(grant.code,7,"fixture/reader"),{status:401});
  await assert.rejects(store.settings(other,{action:"disconnect",id:binding.id}),{status:404});
  assert.equal((await store.list(other)).bindings.length,0);
  const body = (head:string) => ({action:"synchronize",installation:{id:7},repository:{id:88},pull_request:{number:1,base:{sha:base,repo:{id:88}},head:{sha:head,repo:{id:999}}}});
  await store.receive("pull_request","delivery-0001",body(first));
  await assert.rejects(store.receive("pull_request","delivery-0001",body(first)),{status:409});
  await store.receive("pull_request","delivery-0002",body(first));
  assert.deepEqual(await store.tick(),["completed"]);
  assert.equal(publications.length,1);
  assert.equal(publications[0].head,first);
  assert.equal(publications[0].result.conclusion,"failure");
  assert.ok(publications[0].result.annotations.some(annotation=>annotation.path==="skill.ts" && annotation.annotation_level==="failure"));
  assert.deepEqual(policyRequests,[base]);
  assert.equal((await store.list(owner)).checks[0].outcome,"denied");

  remoteHead=next;
  await store.receive("pull_request","delivery-0003",body(hex("4")));
  assert.deepEqual(await store.tick(),["superseded"]);
  assert.equal(publications.length,1);
  await store.receive("pull_request","delivery-0004",body(next));
  denyReport=true;
  for (let i=0;i<3;i++) { await store.tick(); now+=5*60000; }
  const failed = (await store.list(owner)).checks.find(c=>c.head===next);
  assert.equal(failed?.status,"failed"); assert.match(failed!.summary,/permissions/);
  denyReport=false; failAnalysis=true; remoteHead=hex("5");
  await store.receive("pull_request","delivery-0005",body(remoteHead));
  assert.deepEqual(await store.tick(),["failed"]); assert.equal(publications.at(-1)?.result.conclusion,"failure");
  assert.equal((await store.list(other)).checks.length,0);
  await store.settings(owner,{action:"disconnect",id:binding.id});
  assert.deepEqual(await store.receive("pull_request","delivery-0006",body(next)),{accepted:false});
});

test("GitHub HTTP 409 retries stop after three attempts and cannot overwrite a revoked lease", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  const workspace = await new WorkspaceStore(db).workspace();
  let now = Date.now();
  const hooks: { onOpen?: () => Promise<void> } = {};
  const store = new GithubAppStore(db, () => now, {
    verify: async () => fixtureBinding,
    open: async () => {
      await hooks.onOpen?.();
      throw new WorkspaceError("GitHub request failed (HTTP 409).", 409);
    },
    scan: async () => assert.fail("No session was opened"),
  });
  const binding = await store.bind((await store.code(workspace)).code, 7, "fixture/reader");
  const queue = (head: string) => store.receive("pull_request", "delivery-" + head, {
    action: "synchronize", installation: { id: 7 }, repository: { id: 88 },
    pull_request: { number: 1, base: { sha: base, repo: { id: 88 } }, head: { sha: head } },
  });
  await queue(first);
  for (const wait of [60_000, 120_000]) {
    assert.deepEqual(await store.tick(), ["queued"]);
    assert.equal((await store.list(workspace)).checks[0].status, "queued");
    now += wait - 1;
    assert.deepEqual(await store.tick(), []);
    now++;
  }
  assert.deepEqual(await store.tick(), ["failed"]);
  assert.equal((await store.list(workspace)).checks[0].status, "failed");
  await queue(next);
  hooks.onOpen = () => store.settings(workspace, { ...binding, action: "settings", enabled: false });
  assert.deepEqual(await store.tick(), ["superseded"]);
  assert.equal((await store.list(workspace)).checks[0].status, "superseded");
});

test("GitHub client requests only the bound repository and permissions, keeps tokens off archive redirects and emits check runs for exact head", async t => {
  const secret="synthetic-integration-test-secret-000000";
  const key=generateKeyPairSync("rsa",{modulusLength:2048}).privateKey.export({type:"pkcs8",format:"pem"}).toString();
  const env={NIMOROS_GITHUB_APP_ID:"100",NIMOROS_GITHUB_PRIVATE_KEY:key,NIMOROS_GITHUB_WEBHOOK_SECRET:secret,NIMOROS_GITHUB_APP_SLUG:"fixture"};
  const old=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  Object.assign(process.env,env); t.after(()=>{ for(const [key,value] of Object.entries(old)) { if(value===undefined) delete process.env[key]; else process.env[key]=value; } });
  const requests: Record<string,unknown>[]=[];
  t.mock.method(globalThis,"fetch",async(input:string | URL,opts:RequestInit={})=>{
    const path=String(input), req=opts.body ? JSON.parse(String(opts.body)) : {};
    requests.push({path,req});
    if(path.endsWith("/access_tokens")) return Response.json({token:"synthetic-installation-token"});
    if(path.endsWith("/installation")) return Response.json({id:7,suspended_at:null});
    if(path.endsWith("/repos/fixture/reader")) return Response.json({id:88,full_name:"fixture/reader"});
    if(path.includes("/tarball/")) return new Response(null,{status:302,headers:{location:"https://untrusted.invalid/archive"}});
    if(path.includes("/check-runs?")) return Response.json({check_runs:[]});
    if(path.endsWith("/check-runs")) return Response.json({id:123});
    throw new Error("unexpected request");
  });
  assert.equal((await verifyRepositoryInstallation(7,"fixture/reader")).repositoryId,88);
  await assert.rejects(verifyRepositoryInstallation(8,"fixture/reader"),{status:403});
  const session=await openAppSession(fixtureBinding);
  await assert.rejects(session.archive(first),{status:502});
  assert.ok(!requests.some(req=>String(req.path).includes("untrusted.invalid")));
  await session.report(first,"check-fixture",{conclusion:"failure",summary:"Fixture denied",annotations:[]});
  const tokenBody=requests.find(row=>(row.req as {repository_ids?:number[]}).repository_ids);
  assert.deepEqual(tokenBody?.req,{repository_ids:[88],permissions:{contents:"read",pull_requests:"read",checks:"write"}});
  assert.equal((requests.at(-1)!.req as {head_sha:string}).head_sha,first);
});
