#!/usr/bin/env node
import { createJiti } from "jiti";

const load = createJiti(import.meta.url);
const { run } = await load.import("../lib/analysis/cli.ts");
try {
  process.exitCode = await run(process.argv.slice(2), new URL("../lib/server/inspection-worker.mjs", import.meta.url));
} catch (error) {
  process.stderr.write(`Flowmead: ${error instanceof Error ? error.message : "The command failed."}\n`);
  process.exitCode = 1;
}
