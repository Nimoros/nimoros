import { createHash } from "node:crypto";
import type { Policy } from "../model";
import { normalizePolicy } from "../validation";

export function policyDigest(policy: Policy) {
  return createHash("sha256").update(JSON.stringify(normalizePolicy(policy))).digest("hex");
}
