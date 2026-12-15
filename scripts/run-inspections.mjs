import nextEnv from "@next/env";
import { createJiti } from "jiti";
import { setTimeout as delay } from "node:timers/promises";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development", { info() {}, error() {} });
const load = createJiti(import.meta.url);
const { getWorkspaceDatabase } = await load.import("../lib/server/workspace-database.ts");
const { InspectionQueue } = await load.import("../lib/server/jobs.ts");
const { recordHeartbeat } = await load.import("../lib/server/worker-heartbeat.ts");

let stopping = false;
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });
const once = process.argv.includes("--once");
const deadline = once ? Date.now() + 45_000 : Infinity;
const limit = once ? 30 : Infinity;
let lastBeat = 0;
let total = 0;
try {
  const queue = new InspectionQueue(getWorkspaceDatabase());
  do {
    const outcomes = await queue.drainBatch(limit - total);
    if (Date.now() - lastBeat > 15_000) {
      await recordHeartbeat("inspections");
      lastBeat = Date.now();
    }
    if (!outcomes.length) {
      if (once) break;
      if (!stopping) await delay(2000);
    } else {
      total += outcomes.length;
      console.log(JSON.stringify({ inspections: outcomes }));
    }
  } while (!stopping && Date.now() < deadline && total < limit);
  if (once && !total) console.log(JSON.stringify({ inspections: [] }));
} catch {
  console.error("The inspection worker stopped. Verify database access and migrations.");
  process.exitCode = 1;
} finally {
  await getWorkspaceDatabase().close();
}
