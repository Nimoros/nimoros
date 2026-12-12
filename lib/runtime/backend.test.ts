import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { runIsolatedWasm, verifyWasmBackend, wasmLimits } from "./backend";
import { admitWasm } from "./backend-validator";
import { makeTestWasm } from "./backend-fixtures";

test("real V8 worker enforces integer imports, fuel, private memory, finite broker count, emergency stop and wall clock cleanup", async t => {
  const old=process.env.NIMOROS_RUNTIME_ENABLED;
  t.after(()=>{ if(old===undefined) delete process.env.NIMOROS_RUNTIME_ENABLED; else process.env.NIMOROS_RUNTIME_ENABLED=old; });
  delete process.env.NIMOROS_RUNTIME_ENABLED;
  const options={signal:new AbortController().signal,request:async()=>-1};
  const seven=makeTestWasm([0x41,7]);
  await assert.rejects(runIsolatedWasm(seven,options),{code:"disabled"});
  process.env.NIMOROS_RUNTIME_ENABLED="1";
  await verifyWasmBackend();
  const snapshot = Buffer.from(seven);
  const pendingResult = runIsolatedWasm(snapshot, options);
  snapshot.fill(0);
  const first=await pendingResult;
  assert.deepEqual(first,{value:7,fuelUsed:2});
  for(const denied of ["wasi_snapshot_preview1","node:fs","process","net"]) {
    await assert.rejects(runIsolatedWasm(makeTestWasm([0x41,0],{foreignImport:denied}),options),{code:"invalid-module"});
  }
  const realCall=makeTestWasm([0x41,0,0x10,1]);
  assert.equal((await runIsolatedWasm(realCall,options)).value,-1);
  let invalidIndex: number | undefined;
  const negative=makeTestWasm([0x41,0x7f,0x10,1]);
  assert.equal((await runIsolatedWasm(negative,{...options,request:async index=>{invalidIndex=index;return 204;}})).value,-1);
  assert.equal(invalidIndex,-1);
  assert.equal((await runIsolatedWasm(realCall,{...options,request:async id=>id===0?204:-1})).value,204);
  await assert.rejects(runIsolatedWasm(makeTestWasm([0x03,0x40,0x0c,0,0x0b,0x41,0]),{...options,fuel:20}),{code:"fuel-exhausted"});
  // The guest never declares a fuel call. Its loop is bounded by injected checks.
  const tooMany:Array<number>=[];
  for(let i=0;i<wasmLimits.requests+1;i++) tooMany.push(0x41,0,0x10,1,0x1a);
  let invoked=0;
  await assert.rejects(runIsolatedWasm(makeTestWasm([...tooMany,0x41,0]),{...options,request:async()=>++invoked}),{code:"broker-limit"});
  assert.equal(invoked,wasmLimits.requests);
  // Grow an initial 64 KiB memory by 16 pages. V8 returns -1 at the 1 MiB maximum.
  assert.equal((await runIsolatedWasm(makeTestWasm([0x41,16,0x40,0],{memoryPages:16}),options)).value,-1);
  await assert.rejects(runIsolatedWasm(makeTestWasm([0x41,0],{memoryPages:17}),options),{code:"invalid-module"});
  // i32.load at offset 65,536 in a single-page memory faults, even for a static operand.
  await assert.rejects(runIsolatedWasm(makeTestWasm([0x41,0,0x28,2,0x80,0x80,4],{memoryPages:1}),options),{code:"trapped"});
  await assert.rejects(runIsolatedWasm(realCall,{...options,timeoutMs:100,request:async()=>new Promise(()=>{})}),{code:"timed-out"});

  const stop=new AbortController();
  let requested!:()=>void, cleaned=false;
  const held=new Promise<void>(resolve=>{requested=resolve;});
  const active=runIsolatedWasm(realCall,{signal:stop.signal,request:(_idx,signal)=>new Promise<number>(resolve=>{
    signal.addEventListener("abort",()=>{cleaned=true;resolve(-1);},{once:true});requested();
  })});
  await held;
  await assert.rejects(runIsolatedWasm(seven,options),{code:"unavailable"});
  stop.abort();
  await assert.rejects(active,{code:"stopped"});
  assert.equal(cleaned,true);
  assert.equal((await runIsolatedWasm(seven,options)).value,7);

  // Fresh workers isolate scratch from previous snapshots and runs.
  const write=makeTestWasm([0x41,0,0x41,42,0x36,2,0,0x41,0],{memoryPages:1});
  const read=makeTestWasm([0x41,0,0x28,2,0],{memoryPages:1});
  await runIsolatedWasm(write,options);
  assert.equal((await runIsolatedWasm(read,options)).value,0);
});

test("module admission rejects non-ABI sections, multithreading, recursion, floating-point ops and unbounded shapes before compilation",()=>{
  const constant=makeTestWasm([0x41,0]);
  const invalid=[
    Buffer.concat([constant,Buffer.from([11,1,1])]),
    Buffer.concat([constant,Buffer.from([0,0])]),
    Buffer.from([0,97,115,109,1,0,0,0,8,1,0]), // start function
    makeTestWasm([0x10,2]), // recursion
    makeTestWasm([0xfe,0,0]), // threads
    makeTestWasm([0x43,0,0,0,0]), // floating point
    makeTestWasm([0x11,0,0]), // indirect call
    makeTestWasm([0x41,0,...Array(9000).fill(1)]),
    Buffer.alloc(wasmLimits.moduleBytes+1),
  ];
  for(const invalidBytes of invalid) assert.throws(()=>admitWasm(invalidBytes),{code:"invalid-module"});
  const bytes=makeTestWasm([0x41,0],{memoryPages:1});
  const mem=bytes.indexOf(Buffer.from([5,4,1,1,1,1]));
  assert.ok(mem>0);
  bytes[mem+3]=3; assert.throws(()=>admitWasm(bytes),{code:"invalid-module"}); // shared memory
  bytes[mem+3]=0; assert.throws(()=>admitWasm(bytes),{code:"invalid-module"}); // no maximum
});

test("the real Node --jitless host refuses runtime verification when WebAssembly is unavailable",()=>{
  const result = spawnSync(process.execPath, ["--jitless", "-e",
    `const j=require("jiti").createJiti(process.cwd()+"/check.cjs");
     j.import("./lib/runtime/backend.ts").then(m=>m.verifyWasmBackend()).then(()=>process.exitCode=1).catch(e=>{console.log(e.code);process.exitCode=e.code==="unavailable"?0:1});`],
    {env:{...process.env,NIMOROS_RUNTIME_ENABLED:"1"},encoding:"utf8",timeout:5000});
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.trim(),"unavailable");
});
