import nextEnv from "@next/env";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development", { info() {}, error() {} });
const controller = new AbortController();
for (const signal of ["SIGTERM","SIGINT"]) process.on(signal,()=>controller.abort());
const jobs = [["scripts/run-monitor.mjs"]];
if (process.env.NIMOROS_GITHUB_APP_ID) jobs.push(["scripts/github-app.mjs","once"]);
async function run(args) {
  while (!controller.signal.aborted) {
    const started = Date.now();
    const child = spawn(process.execPath,args,{stdio:"inherit"});
    const timer = setTimeout(()=>child.kill("SIGTERM"),150000);
    try {
      const [code] = await once(child,"exit");
      if (code !== 0) console.error(JSON.stringify({event:"worker_failure",worker:args[0],code}));
    } finally { clearTimeout(timer); }
    await delay(Math.max(1000,60000-(Date.now()-started)),undefined,{signal:controller.signal})
      .catch(error=>{ if (error.name !== "AbortError") throw error; });
  }
}
await Promise.all(jobs.map(run));
