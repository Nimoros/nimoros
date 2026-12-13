import { test } from "node:test";
import { createWorkspaceDatabase } from "./workspace-database";
import { launchContract } from "./launch-contract";

test("workspace deletion, retention, shared quotas and readiness remain scoped and durable",async t=>{
  const db=createWorkspaceDatabase(":memory:");
  t.after(()=>db.close());
  await launchContract(db);
});
