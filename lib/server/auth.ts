import { createHash, randomBytes } from "node:crypto";
import { WorkspaceError } from "./http";
import type { WorkspaceDatabase } from "./workspace-database";

export const sessionSeconds = 30 * 24 * 60 * 60;
const opaque = /^[0-9a-f]{64}$/;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export class AccountStore {
  constructor(private db: WorkspaceDatabase, private now = Date.now) {}

  async session(token?: string) {
    if (!token || !opaque.test(token)) return;
    const [row] = await this.db.query(
      "SELECT workspace, expires_at FROM nimoros.workspace_sessions WHERE token_hash=? AND expires_at>?",
      [digest(token), new Date(this.now()).toISOString()],
    );
    if (row) return { workspace: String(row.workspace), expiresAt: String(row.expires_at) };
  }

  // A copied pre-sign-in guest cookie must stop working immediately after a claim.
  async guest(id?: string) {
    if (!id || !opaque.test(id)) return;
    const [row] = await this.db.query(`SELECT w.id FROM nimoros.workspaces w
      WHERE w.id=? AND NOT EXISTS (SELECT 1 FROM nimoros.workspace_accounts a WHERE a.workspace=w.id)`, [id]);
    return row ? id : undefined;
  }

  async signIn(guest: string, verifiedUser: string) {
    const token = randomBytes(32).toString("hex");
    const now = this.now();
    const issued = new Date(now).toISOString();
    const expires = new Date(now + sessionSeconds * 1000).toISOString();
    return this.db.transaction(guest, true, async db => {
      // The two unique constraints arbitrate concurrent sign-ins across devices.
      // A returning account always reopens its own workspace. No guest data is merged.
      await db.query(`INSERT INTO nimoros.workspace_accounts(workspace,user_id,claimed_at)
        SELECT id,?,? FROM nimoros.workspaces WHERE id=? ON CONFLICT DO NOTHING`, [verifiedUser, issued, guest]);
      const [owner] = await db.query("SELECT workspace FROM nimoros.workspace_accounts WHERE user_id=?", [verifiedUser]);
      if (!owner) throw new WorkspaceError("This guest workspace is no longer available. Open Settings and sign in again.", 409);
      const workspace = String(owner.workspace);
      await db.query("DELETE FROM nimoros.workspace_sessions WHERE workspace=? AND expires_at<=?", [workspace, issued]);
      await db.query("INSERT INTO nimoros.workspace_sessions(token_hash,workspace,expires_at) VALUES(?,?,?)",
        [digest(token), workspace, expires]);
      return { token, claimedGuest: workspace === guest };
    });
  }

  async signOut(token: string | undefined, everywhere: boolean) {
    if (!token || !opaque.test(token)) return;
    if (everywhere) {
      await this.db.query(`DELETE FROM nimoros.workspace_sessions WHERE workspace IN (
        SELECT workspace FROM nimoros.workspace_sessions WHERE token_hash=? AND expires_at>?
      )`, [digest(token), new Date(this.now()).toISOString()]);
    } else {
      await this.db.query("DELETE FROM nimoros.workspace_sessions WHERE token_hash=?", [digest(token)]);
    }
  }
}
