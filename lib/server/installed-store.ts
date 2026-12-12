import { createHash, randomBytes } from "node:crypto";
import { parseInventory, type Inventory, type InventoryState } from "../installed/inventory";
import { WorkspaceError } from "./http";
import { recordIntegrityAlerts } from "./monitor-alerts";
import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const invalidDevice = () => new WorkspaceError("This device is disconnected or its credential is invalid.", 401);

function sanitized(input: unknown): Inventory {
  try { return parseInventory(input); }
  catch { throw new WorkspaceError("Choose a valid sanitized NIMOROS inventory export.", 400); }
}

export class InstalledStore {
  constructor(private readonly db: WorkspaceDatabase, private readonly now: () => number = Date.now) {}

  async list(workspace: string): Promise<InventoryState> {
    return this.db.transaction(workspace, false, async db => {
      const devices = await db.query("SELECT id, created_at, last_sync, revoked_at FROM nimoros.inventory_devices WHERE workspace = ? ORDER BY created_at DESC, id", [workspace]);
      const inventories = await db.query("SELECT device_id, saved_at, data FROM nimoros.installed_inventories WHERE workspace = ? ORDER BY saved_at DESC, device_id", [workspace]);
      return {
        devices: devices.map(row => ({ id: String(row.id), createdAt: String(row.created_at),
          lastSync: row.last_sync ? String(row.last_sync) : null, revokedAt: row.revoked_at ? String(row.revoked_at) : null })),
        observations: inventories.map(row => ({ deviceId: String(row.device_id), savedAt: String(row.saved_at), inventory: JSON.parse(String(row.data)) as Inventory })),
      };
    });
  }

  async createPairing(workspace: string) {
    const code = randomBytes(16).toString("hex");
    const expiresAt = new Date(this.now() + 5 * 60_000).toISOString();
    await this.db.transaction(workspace, true, async db => {
      await db.query("INSERT INTO nimoros.inventory_pairings (workspace, code_hash, expires_at) VALUES (?, ?, ?) ON CONFLICT (workspace) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at", [workspace, hash(code), expiresAt]);
    });
    return { code, expiresAt };
  }

  async pair(code: unknown) {
    const error = new WorkspaceError("Pairing code expired, already used, or invalid.", 401);
    if (typeof code !== "string" || !/^[a-f0-9]{32}$/.test(code)) throw error;
    const codeHash = hash(code);
    const [match] = await this.db.query("SELECT workspace FROM nimoros.inventory_pairings WHERE code_hash = ?", [codeHash]);
    if (!match) throw error;
    const workspace = String(match.workspace);
    return this.db.transaction(workspace, true, async db => {
      const timestamp = new Date(this.now()).toISOString();
      const consumed = await db.query("DELETE FROM nimoros.inventory_pairings WHERE workspace = ? AND code_hash = ? AND expires_at > ? RETURNING workspace", [workspace, codeHash, timestamp]);
      if (!consumed.length) throw error;
      const [count] = await db.query("SELECT count(*) AS total FROM nimoros.inventory_devices WHERE workspace = ? AND revoked_at IS NULL", [workspace]);
      if (Number(count.total) >= 10) throw new WorkspaceError("Disconnect a device before pairing another.", 409);
      const deviceId = "device-" + randomBytes(12).toString("hex");
      const token = "nd_" + randomBytes(48).toString("base64url");
      await db.query("INSERT INTO nimoros.inventory_devices (workspace, id, token_hash, created_at) VALUES (?, ?, ?, ?)", [workspace, deviceId, hash(token), timestamp]);
      return { deviceId, token };
    });
  }

  async verifyDeviceToken(token: string) {
    if (typeof token !== "string" || !/^nd_[A-Za-z0-9_-]{64}$/.test(token)) throw invalidDevice();
    const [device] = await this.db.query("SELECT workspace, id FROM nimoros.inventory_devices WHERE token_hash = ? AND revoked_at IS NULL", [hash(token)]);
    if (!device) throw invalidDevice();
    return { workspace: String(device.workspace), deviceId: String(device.id) };
  }

  private async save(db: WorkspaceDatabase, workspace: string, deviceId: string, input: unknown) {
    const inventory = sanitized(input);
    const savedAt = new Date(this.now()).toISOString();
    if (Date.parse(inventory.observedAt) > this.now() + 5 * 60_000) throw new WorkspaceError("Check the scanning device clock before syncing.", 400);
    const written = await db.query(`INSERT INTO nimoros.installed_inventories (workspace, device_id, observed_at, saved_at, data)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT (workspace, device_id) DO UPDATE SET
      data = excluded.data, saved_at = excluded.saved_at, observed_at = excluded.observed_at
      WHERE installed_inventories.observed_at < excluded.observed_at
        OR (installed_inventories.observed_at = excluded.observed_at AND installed_inventories.data = excluded.data)
      RETURNING device_id`, [workspace, deviceId, inventory.observedAt, savedAt, JSON.stringify(inventory)]);
    if (!written.length) throw new WorkspaceError("A newer or conflicting observation is already saved. Scan again to record a new observation.", 409);
    return inventory;
  }

  async saveImport(workspace: string, input: unknown) {
    return this.db.transaction(workspace, true, async db => {
      // An unpaired file is a claim. Keep every manual integrity result explicitly unverified.
      const inventory = sanitized(input);
      for (const skill of inventory.skills) skill.integrity = "unverified";
      await this.save(db, workspace, "import", inventory);
    });
  }

  async sync(token: string, input: unknown) {
    const { workspace, deviceId } = await this.verifyDeviceToken(token);
    return this.db.transaction(workspace, true, async db => {
      const touched = await db.query("UPDATE nimoros.inventory_devices SET last_sync = ? WHERE workspace = ? AND id = ? AND token_hash = ? AND revoked_at IS NULL RETURNING id",
        [new Date(this.now()).toISOString(), workspace, deviceId, hash(token)]);
      if (!touched.length) throw invalidDevice();
      const inventory = await this.save(db, workspace, deviceId, input);
      await recordIntegrityAlerts(db, workspace, deviceId, inventory);
    });
  }

  async revoke(workspace: string, deviceId: string) {
    return this.db.transaction(workspace, true, async db => {
      const result = await db.query("UPDATE nimoros.inventory_devices SET token_hash = NULL, revoked_at = coalesce(revoked_at, ?) WHERE workspace = ? AND id = ? RETURNING id",
        [new Date(this.now()).toISOString(), workspace, deviceId]);
      if (!result.length) throw new WorkspaceError("Device unavailable in this workspace.", 404);
    });
  }
}

export function getInstalledStore() {
  return new InstalledStore(getWorkspaceDatabase());
}
