import { createHash, randomBytes } from "node:crypto";
import { WorkspaceError } from "./http";
import type { WorkspaceDatabase } from "./workspace-database";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export class DeveloperKeys {
  constructor(private readonly db: WorkspaceDatabase) {}

  async list(workspace: string) {
    const [account] = await this.db.query("SELECT 1 FROM nimoros.workspace_accounts WHERE workspace=?", [workspace]);
    if (!account) return { signedIn: false, keys: [] };
    const keys = await this.db.query("SELECT id,created_at FROM nimoros.developer_keys WHERE workspace=? ORDER BY created_at DESC", [workspace]);
    return { signedIn: true, keys };
  }

  async create(workspace: string) {
    return this.db.transaction(workspace,true,async tx=>{
      const { signedIn, keys } = await new DeveloperKeys(tx).list(workspace);
      if (!signedIn) throw new WorkspaceError("Sign in before issuing an API key.",403);
      if (keys.length >= 3) throw new WorkspaceError("Revoke an existing key before creating another.",409);
      const id = randomBytes(8).toString("hex");
      const token = "nmr_" + id + "_" + randomBytes(32).toString("hex");
      await tx.query("INSERT INTO nimoros.developer_keys(workspace,id,token_hash,created_at) VALUES(?,?,?,?)",
        [workspace,id,hash(token),new Date().toISOString()]);
      return token;
    });
  }

  async revoke(workspace: string,id: string) {
    const [removed] = await this.db.query("DELETE FROM nimoros.developer_keys WHERE workspace=? AND id=? RETURNING id",[workspace,id]);
    if (!removed) throw new WorkspaceError("Key not found.",404);
  }

  async verify(header: string | null) {
    const token = /^Bearer (nmr_[0-9a-f]{16}_[0-9a-f]{64})$/i.exec(header ?? "")?.[1];
    const [row] = token ? await this.db.query("SELECT workspace FROM nimoros.developer_keys WHERE token_hash=?",[hash(token)]) : [];
    if (!row) throw new WorkspaceError("Provide a valid directory API key.",401);
    return String(row.workspace);
  }
}
