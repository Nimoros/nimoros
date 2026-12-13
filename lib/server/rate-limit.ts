import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { WorkspaceError } from "./http";
import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";

// Requests per minute per workspace, trusted client address, and deployment.
// The global ceiling also covers anonymous clients before a cookie is issued.
const budgets = {
  scan: [15, 40, 180], zip: [8, 20, 60], rating: [30, 60, 600], auth: [6, 12, 120],
  analyst: [20, 45, 180], publish: [8, 25, 90], create: [10, 25, 300],
  community: [30, 60, 600], api: [60, 120, 1200],
} as const;
type Scope = keyof typeof budgets;
const hash = (key: string) => createHash("sha256").update(key).digest("hex");

// One atomic statement prevents different instances from admitting the last request twice.
export async function consume(db: WorkspaceDatabase, bucket: string, max: number, now: number) {
  const expires = (Math.floor(now / 60_000) + 1) * 60_000;
  const [row] = await db.query(`INSERT INTO nimoros.request_limits AS limits (bucket,expires_at,used) VALUES(?,?,1)
    ON CONFLICT(bucket) DO UPDATE SET
      used=CASE WHEN limits.expires_at<=? THEN 1 ELSE limits.used+1 END,
      expires_at=CASE WHEN limits.expires_at<=? THEN excluded.expires_at ELSE limits.expires_at END
    WHERE limits.expires_at<=? OR limits.used<? RETURNING used`, [bucket,expires,now,now,now,max]);
  if (!row) {
    const seconds = Math.ceil((expires-now)/1000);
    throw new WorkspaceError(`Too many requests. Try again in ${seconds} seconds.`,429,seconds);
  }
}

export async function enforceLimit(request: Request, scope: Scope, workspace?: string, db = getWorkspaceDatabase()) {
  const [perWorkspace, perAddress, global] = budgets[scope];
  const now = Date.now();
  // Only trust an address header explicitly overwritten by the deployment proxy.
  const address = process.env.NIMOROS_TRUST_PROXY === "1" ? request.headers.get("x-real-ip")?.trim() : "";
  if (workspace) await consume(db,scope + ":w:" + hash(workspace),perWorkspace,now);
  if (address && isIP(address)) await consume(db,scope + ":ip:" + hash(address + Math.floor(now/60000)),perAddress,now);
  await consume(db,scope + ":global",global,now);
}

export function githubCooldown(db: WorkspaceDatabase) {
  return {
    async until(name: string) {
      const [row] = await db.query("SELECT expires_at FROM nimoros.request_limits WHERE bucket=?", ["github:" + name]);
      return Number(row?.expires_at ?? 0);
    },
    async pause(name: string, until: number) {
      await db.query(`INSERT INTO nimoros.request_limits AS limits(bucket,expires_at,used) VALUES(?,?,0)
        ON CONFLICT(bucket) DO UPDATE SET expires_at=excluded.expires_at WHERE excluded.expires_at>limits.expires_at`,
        ["github:" + name, until]);
    },
  };
}
