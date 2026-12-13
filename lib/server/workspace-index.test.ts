import { test } from "node:test";
import { createWorkspaceDatabase } from "./workspace-database";
import { workspaceIndexContract } from "./workspace-index-contract";

test("workspace summaries page across tied timestamps and preserve dashboard, review, export and comparison results", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  await workspaceIndexContract(db);
});
