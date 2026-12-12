import nextEnv from "@next/env";
import { createJiti } from "jiti";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development", { info() {}, error() {} });
const load = createJiti(import.meta.url);
const { getWorkspaceDatabase } = await load.import("../lib/server/workspace-database.ts");
try {
  const { getMonitorStore } = await load.import("../lib/server/monitor-store.ts");
  const { runNotificationTick } = await load.import("../lib/server/notifications.ts");
  const results = await getMonitorStore().tick();
  const deliveries = await runNotificationTick();
  console.log(JSON.stringify({ checks: results, deliveries }));
  if (results.includes("failed")) process.exitCode = 1;
} catch {
  console.error("Monitoring worker could not complete. Verify database access and migrations.");
  process.exitCode = 1;
} finally { await getWorkspaceDatabase().close(); }
