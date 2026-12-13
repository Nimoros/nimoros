import nextEnv from "@next/env";
import { createJiti } from "jiti";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development", { info() {}, error() {} });
const load = createJiti(import.meta.url);
const { getWorkspaceDatabase } = await load.import("../lib/server/workspace-database.ts");
try {
  const { getMonitorStore } = await load.import("../lib/server/monitor-store.ts");
  const { runNotificationTick } = await load.import("../lib/server/notifications.ts");
  const { recordHeartbeat } = await load.import("../lib/server/worker-heartbeat.ts");
  const { runMaintenance } = await load.import("../lib/server/data-retention.ts");
  const results = await getMonitorStore().drain();
  const deliveries = await runNotificationTick();
  const purged = await runMaintenance();
  await recordHeartbeat("monitor");
  console.log(JSON.stringify({ checks: results, deliveries, purged }));
  if (results.includes("failed")) process.exitCode = 1;
} catch {
  console.error("Monitoring worker could not complete. Verify database access and migrations.");
  process.exitCode = 1;
} finally { await getWorkspaceDatabase().close(); }
