import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { makeTestWasm } from "./backend-fixtures";
import { parseRuntimeAudit } from "./audit-format";

test("runtime CLI requires explicit opt-in, exact approved bytes, runs the real fixture and exports only observed event fields", t => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "nimoros-runtime-cli-")));
  t.after(() => rmSync(temp, {recursive:true, force:true}));
  const root = join(temp,"synthetic"), policy = join(temp,"policy.json"), state = join(temp,"state");
  const target = resolve("bin/flowmead.mjs");
  cpSync("samples/runtime-counter/skill",root,{recursive:true});
  cpSync("samples/runtime-counter/policy.json",policy);
  const env = { ...process.env, NIMOROS_STATE_DIR:state, NIMOROS_RUNTIME_ENABLED:"0" };
  function cli(...args: string[]) {
    const result = spawnSync(process.execPath,[target,...args],{env,encoding:"utf8",timeout:30000});
    assert.ifError(result.error ?? null);
    return result;
  }
  const run = () => cli("runtime","run","--path",root,"--policy",policy,"--confirm");
  assert.deepEqual(JSON.parse(cli("runtime","status").stdout),{enabled:false, verified:false, backend:"wasm",status:"disabled"});
  assert.equal(run().status,1);
  assert.equal(existsSync(state),false);
  env.NIMOROS_RUNTIME_ENABLED = "1";
  const availability = cli("runtime","status");
  if (!["darwin", "linux"].includes(process.platform)) {
    assert.equal(availability.status,1);
    assert.equal(JSON.parse(availability.stdout).verified,false);
    return;
  }
  assert.equal(availability.status,0,availability.stderr);
  assert.equal(JSON.parse(availability.stdout).verified,true);
  assert.match(run().stderr,/approve/i);
  function approve() {
    const report = cli("approve","--path",root);
    assert.equal(report.status,0,report.stderr);
    const {digest} = JSON.parse(report.stdout);
    const saved = cli("approve","--path",root,"--digest",digest,"--confirm");
    assert.equal(saved.status,0,saved.stderr);
    return digest;
  }
  const digest = approve();
  const missingConsent = cli("runtime","run","--path",root,"--policy",policy);
  assert.equal(missingConsent.status,1);
  const result = run();
  assert.equal(result.status,0,result.stderr);
  assert.equal(JSON.parse(result.stdout).value,7);
  assert.match(result.stderr,/started · module/);
  const file = join(temp,"audit.json");
  assert.equal(cli("runtime","audit","--json","--out",file).status,0);
  const log = readFileSync(file,"utf8");
  assert.doesNotMatch(log,/runtime-counter|policy\.json|fixture|\/Users\/|\.wasm|https?:/);
  const audit = parseRuntimeAudit(log);
  assert.equal(audit.runs.length,1);
  assert.equal(audit.runs[0].digest,"sha256:"+digest);
  assert.equal(audit.runs[0].status,"completed");
  assert.deepEqual(audit.runs[0].events.map(e=>e.type),["started","completed"]);
  assert.equal(cli("runtime","stop","--id",audit.runs[0].id).status,1);
  assert.equal(cli("runtime","audit","--out",file).status,1);

  writeFileSync(join(root,"skill.wasm"),makeTestWasm([0x41,0,0x10,1]));
  const modified = run();
  assert.equal(modified.status,1);
  assert.match(modified.stderr,/differ.*approval/);
  const config = JSON.parse(readFileSync(policy,"utf8"));
  config.capabilities.push({operation:"external_api",method:"HEAD",url:"https://runtime-fixture.example.org/status",reason:"Check fixture status"});
  writeFileSync(policy,JSON.stringify(config));
  approve();
  const denial = run(); // Piped stdin cannot grant a permission.
  assert.equal(denial.status,2,denial.stderr);
  assert.equal(JSON.parse(denial.stdout).value,-1);
  const denied = parseRuntimeAudit(cli("runtime","audit","--json").stdout).runs[0];
  assert.equal(denied.status,"denied");
  assert.deepEqual(denied.events.filter(e=>e.operation === "fetch").map(e=>e.type),["request","denied"]);
  assert.deepEqual(JSON.parse(cli("runtime","permissions","--json").stdout),[]);
  assert.equal(cli("runtime","revoke","--id","unknown").status,1);
});
