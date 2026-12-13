import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { jobsContract } from "./jobs-contract";
import { createWorkspaceDatabase } from "./workspace-database";

test("manual inspection workers drain without polling, recover leases and preserve cancellation across connections", { timeout: 20_000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "nimoros-queue-"));
  const file = join(dir, "queue.sqlite");
  const db = createWorkspaceDatabase(file), second = createWorkspaceDatabase(file);
  t.after(async () => { await db.close(); await second.close(); rmSync(dir, { recursive: true, force: true }); });
  await jobsContract(db, second);
});
