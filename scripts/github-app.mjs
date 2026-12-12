import nextEnv from "@next/env";
import { parseArgs } from "node:util";
import { createJiti } from "jiti";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development", { info() {}, error() {} });
const load = createJiti(import.meta.url);
const { getWorkspaceDatabase } = await load.import("../lib/server/workspace-database.ts");
try {
  const { getGithubAppStore } = await load.import("../lib/server/github-app-store.ts");
  const [command,...args] = process.argv.slice(2);
  if (command === "bind") {
    const { values } = parseArgs({ args, options:{ code:{type:"string"},installation:{type:"string"},repository:{type:"string"} } });
    const binding = await getGithubAppStore().bind(values.code ?? "", Number(values.installation), values.repository ?? "");
    console.log("Bound GitHub repository " + binding.repository + ".");
  } else if (command === "once") {
    const checks = await getGithubAppStore().tick();
    console.log(JSON.stringify({ checks }));
    if (checks.includes("failed")) process.exitCode = 1;
  } else throw new Error("Unknown GitHub command.");
} catch (error) {
  console.error(error?.name === "WorkspaceError" || Number.isInteger(error?.status) ? error.message : "GitHub operation failed. Check parameters, database and app credentials.");
  process.exitCode = 1;
} finally { await getWorkspaceDatabase().close(); }
