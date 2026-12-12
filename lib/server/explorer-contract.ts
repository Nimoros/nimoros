import assert from "node:assert/strict";
import { readLocalSource } from "../analysis/local";
import { exportJson } from "../export";
import type { WorkspaceDatabase } from "./workspace-database";
import { WorkspaceStore } from "./workspace-store";
import { scanRepository } from "./scan";
import { ExplorerStore } from "./explorer-store";
import { WorkspaceError } from "./http";
import type { RepositorySource } from "./github";

export async function explorerContract(db:WorkspaceDatabase) {
  const store=new WorkspaceStore(db);
  const owner=await store.workspace(), outsider=await store.workspace();
  let now=Date.now(), privateSource=false, pointer="1".repeat(40), fetched=0;
  const project={ id:"github-909", name:"fixture/explorer", repository:"https://github.com/fixture/explorer", ref:"main", description:"Synthetic public fixture" };
  const snapshot=(rev:string):RepositorySource=>({ ...readLocalSource(rev==="1".repeat(40)?"samples/market-reader/v1":"samples/market-reader/v1.1"),
    ref:"stable",requestedRef:"stable",scope:"",revision:rev,project });
  const source=snapshot(pointer);
  const original=await store.saveInspection(owner,source,scanRepository(source));
  await store.saveDecision(owner,original.id,{action:"acknowledged",reason:"PRIVATE_REVIEW_FIXTURE"});
  const publicStore=new ExplorerStore(db,{
    resolve:async (repo,sha)=>{
      if(privateSource) throw new WorkspaceError("Private repository.",404);
      assert.equal(repo,project.repository);
      assert.match(sha,/^[a-f0-9]{40}$/);
      return {project,repository:repo,revision:sha,ref:sha};
    },
    download:async identity=>{fetched++; return snapshot(identity.revision);},
    scan:async input=>scanRepository(input),
  },()=>now);
  assert.equal((await publicStore.search()).total,0);
  const imported=await store.importReport(outsider,exportJson(original));
  await assert.rejects(publicStore.preview(outsider,imported.id),{status:404});
  await assert.rejects(publicStore.preview(outsider,original.id),{status:404});
  assert.equal(fetched,0);

  const expired=await publicStore.preview(owner,original.id);
  assert.equal((await publicStore.search()).total,0);
  now+=11*60000;
  await assert.rejects(publicStore.publish(owner,expired.token),{status:409});
  const draft=await publicStore.preview(owner,original.id);
  assert.equal(draft.snapshot.commit,pointer);
  await assert.rejects(publicStore.publish(outsider,draft.token),{status:409});
  privateSource=true;
  await assert.rejects(publicStore.publish(owner,draft.token),{status:404});
  assert.equal((await publicStore.search()).total,0);
  privateSource=false;
  const results=await Promise.allSettled([publicStore.publish(owner,draft.token),publicStore.publish(owner,draft.token)]);
  assert.equal(results.filter(result=>result.status==="fulfilled").length,1);
  const id=draft.snapshot.id, active=await publicStore.snapshot(id);
  assert.ok(active); assert.equal(active.id,id);
  const publicJson=JSON.stringify(active);
  for(const forbidden of [owner,outsider,original.id,original.projectId,"MARKET_API_KEY","PRIVATE_REVIEW_FIXTURE","api.market.example","policyReference","credentialSource"]) {
    assert.ok(!publicJson.includes(forbidden), "Private workspace field appeared in public projection");
  }
  assert.equal((await publicStore.ownership(outsider,original.id)).id,null);
  const query=await publicStore.search({q:"fixture/explorer",permission:"external_api",credential:"API key",since:new Date(now-86400000).toISOString().slice(0,10)});
  assert.equal(query.total,1);
  for (const since of ["invalid", "2026-02-29", "2026-04-31"]) {
    await assert.rejects(publicStore.search({ since }), { status: 400, message: "Choose a valid scan date." });
  }
  await assert.doesNotReject(publicStore.search({ since: "2024-02-29" }));
  assert.equal((await publicStore.search({permission:"transaction"})).total,0);
  assert.equal((await publicStore.search({q:"%"})).total,0);

  pointer="2".repeat(40);
  now+=60000;
  const moved=snapshot(pointer);
  const update=await store.saveInspection(owner,moved,scanRepository(moved));
  const newer=await publicStore.preview(owner,update.id);
  await publicStore.publish(owner,newer.token);
  assert.equal((await publicStore.detail(id))!.timeline.length,2);
  assert.equal((await publicStore.compare(id,newer.snapshot.id))!.before.commit,"1".repeat(40));
  assert.equal((await publicStore.snapshot(id))!.commit,"1".repeat(40));
  await assert.rejects(publicStore.withdraw(outsider,id),{status:404});
  await publicStore.withdraw(owner,id);
  assert.equal(await publicStore.snapshot(id),null);
  assert.equal(await publicStore.detail(id),null);
  assert.equal(await publicStore.compare(id,newer.snapshot.id),null);
  assert.equal((await publicStore.detail(newer.snapshot.id))!.timeline.length,1);
  assert.equal((await publicStore.search()).total,1);
  await assert.rejects(publicStore.publish(owner,draft.token),{status:409});
  await publicStore.withdraw(owner,newer.snapshot.id);
  assert.equal((await publicStore.search()).total,0);
}
