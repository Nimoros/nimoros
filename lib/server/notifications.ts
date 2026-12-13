import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import type { ChannelKind, DeliveryState, NotificationSettings } from "../notifications";
import { WorkspaceError } from "./http";
import { buildDelivery, deliverHttps, parseChannel, pinnedDestination, type ChannelConfig, type Transport } from "./notification-transport";
import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";

const categories: Record<string, string> = {
  "credential-destination": "new credential destination", "expanded-access": "expanded access",
  "dependency-change": "dependency change", "policy-violation": "policy violation",
  "integrity-drift": "installed content changed", "coverage-regression": "reduced analysis coverage",
};
const weekMs = 7 * 24 * 60 * 60 * 1000;

function encryptionKey() {
  const encoded = process.env.NIMOROS_NOTIFICATION_KEY ?? "";
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) return undefined;
  const key = Buffer.from(encoded, "base64");
  return key.length === 32 && key.toString("base64") === encoded ? key : undefined;
}

function encrypt(key: Buffer, context: string, config: ChannelConfig) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(config), "utf8"), cipher.final()]);
  return [iv, ciphertext, cipher.getAuthTag()].map(b => b.toString("base64url")).join(".");
}

function decrypt(key: Buffer, context: string, kind: ChannelKind, value: string) {
  const [iv, data, tag] = value.split(".").map(x => Buffer.from(x, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(tag);
  return parseChannel(kind, JSON.parse(Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8")));
}

export async function enqueueNotifications(db: WorkspaceDatabase, workspace: string, alertId: string, kind: string) {
  const channels = await db.query("SELECT kind, version FROM nimoros.notification_channels WHERE workspace = ? AND enabled = 1", [workspace]);
  const time = new Date().toISOString();
  const category = Object.hasOwn(categories, kind) ? categories[kind] : "access change";
  for (const item of channels) {
    await db.query(`INSERT INTO nimoros.notification_deliveries
      (workspace, id, channel, alert_id, category, version, created_at, updated_at, status, attempts, due_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, ?) ON CONFLICT (workspace, channel, alert_id) DO NOTHING`,
      [workspace, randomUUID(), item.kind as string, alertId, category, item.version as string, time, time, time]);
  }
}

export class NotificationStore {
  constructor(private readonly db: WorkspaceDatabase, private readonly key = encryptionKey(),
    private readonly send: Transport = deliverHttps, private readonly now: () => number = Date.now,
    private readonly resolveDestination = pinnedDestination) {}

  async settings(workspace: string): Promise<NotificationSettings> {
    return this.db.transaction(workspace, false, async db => {
      const channels = await db.query("SELECT kind, enabled, updated_at FROM nimoros.notification_channels WHERE workspace = ? ORDER BY kind", [workspace]);
      const [weekly] = await db.query("SELECT next_at FROM nimoros.weekly_digests WHERE workspace=?", [workspace]);
      const jobs = await db.query(`SELECT d.id, d.channel, d.alert_id, d.status, d.attempts, d.created_at, d.updated_at, d.detail,
        CASE WHEN d.status='failed' AND c.version=d.version AND c.enabled=1 THEN 1 ELSE 0 END AS can_retry
        FROM nimoros.notification_deliveries d JOIN nimoros.notification_channels c ON c.workspace=d.workspace AND c.kind=d.channel
        WHERE d.workspace = ? ORDER BY d.created_at DESC, d.id LIMIT 50`, [workspace]);
      return { storageReady: Boolean(this.key), nextDigestAt: weekly ? String(weekly.next_at) : null,
        channels: channels.map(c => ({ kind: c.kind as ChannelKind, enabled: Number(c.enabled) === 1, configuredAt: String(c.updated_at) })),
        deliveries: jobs.map(j => ({ id: String(j.id), channel: j.channel as ChannelKind, weekly: String(j.alert_id).startsWith("weekly-"),
          status: j.status as DeliveryState["status"], attempts: Number(j.attempts),
          createdAt: String(j.created_at), updatedAt: String(j.updated_at), detail: j.detail ? String(j.detail) : null, canRetry: Number(j.can_retry) === 1 })) };
    });
  }

  async configure(workspace: string, kind: ChannelKind, values: unknown) {
    if (!this.key) throw new WorkspaceError("Set NIMOROS_NOTIFICATION_KEY on the server to store channel settings.", 503);
    const config = parseChannel(kind, values);
    if (config.kind === "webhook") {
      try { await this.resolveDestination(new URL(config.url)); }
      catch { throw new WorkspaceError("The webhook must resolve to public Internet addresses.", 400); }
    }
    const version = randomUUID();
    const encoded = encrypt(this.key, workspace + "/" + kind + "/" + version, config);
    const time = new Date(this.now()).toISOString();
    return this.db.transaction(workspace, true, async db => {
      await db.query(`INSERT INTO nimoros.notification_channels(workspace,kind,version,config,enabled,updated_at)
        VALUES (?,?,?,?,1,?) ON CONFLICT (workspace,kind) DO UPDATE SET version = excluded.version,
        config = excluded.config, enabled = 1, updated_at = excluded.updated_at`, [workspace, kind, version, encoded, time]);
      await this.cancelPending(db, workspace, kind, time);
    });
  }

  private async cancelPending(db: WorkspaceDatabase, workspace: string, kind: ChannelKind, time: string) {
    // A new recipient must be enrolled separately.
    if (kind === "email") await db.query("DELETE FROM nimoros.weekly_digests WHERE workspace=?", [workspace]);
    return db.query(`UPDATE nimoros.notification_deliveries SET status='cancelled', updated_at=?, lease=NULL, detail='Channel settings changed'
      WHERE workspace=? AND channel=? AND status IN ('queued','sending')`, [time, workspace, kind]);
  }

  async setWeeklyDigest(workspace: string, enabled: boolean) {
    return this.db.transaction(workspace, true, async db => {
      if (!enabled) {
        await db.query("DELETE FROM nimoros.weekly_digests WHERE workspace=?", [workspace]);
        await db.query(`UPDATE nimoros.notification_deliveries SET status='cancelled', updated_at=?, lease=NULL, detail='Weekly summary disabled'
          WHERE workspace=? AND channel='email' AND alert_id LIKE 'weekly-%' AND status IN ('queued','sending','failed')`,
          [new Date(this.now()).toISOString(), workspace]);
        return;
      }
      const [email] = await db.query("SELECT 1 FROM nimoros.notification_channels WHERE workspace=? AND kind='email' AND enabled=1", [workspace]);
      if (!this.key || !email) throw new WorkspaceError("Configure the email channel first.", 409);
      await db.query("INSERT INTO nimoros.weekly_digests(workspace,next_at) VALUES(?,?) ON CONFLICT(workspace) DO NOTHING",
        [workspace, new Date(this.now() + weekMs).toISOString()]);
    });
  }

  private async scheduleDigests() {
    if (!this.key) return;
    const now = this.now(), time = new Date(now).toISOString();
    const due = await this.db.query(`SELECT workspace, next_at FROM nimoros.weekly_digests
      WHERE next_at<=? ORDER BY next_at,workspace LIMIT 32`, [time]);
    for (const row of due) {
      const workspace = String(row.workspace);
      await this.db.transaction(workspace, true, async db => {
        // After downtime, send only the most recent complete seven-day period.
        const initial = Date.parse(String(row.next_at));
        const end = initial + Math.floor((now - initial) / weekMs) * weekMs;
        const until = new Date(end).toISOString(), from = new Date(end - weekMs).toISOString();
        const [claimed] = await db.query(`UPDATE nimoros.weekly_digests SET next_at=?
          WHERE workspace=? AND next_at=? RETURNING workspace`, [new Date(end + weekMs).toISOString(), workspace, String(row.next_at)]);
        if (!claimed) return;
        const [email] = await db.query("SELECT version FROM nimoros.notification_channels WHERE workspace=? AND kind='email' AND enabled=1", [workspace]);
        if (!email) return;
        const [totals] = await db.query(`SELECT
          (SELECT count(*) FROM public.reports WHERE workspace=? AND created_at>=? AND created_at<?) AS reports,
          (SELECT count(*) FROM nimoros.monitor_alerts WHERE workspace=? AND created_at>=? AND created_at<?) AS alerts,
          (SELECT count(*) FROM nimoros.scan_jobs WHERE workspace=? AND status='failed' AND updated_at>=? AND updated_at<?) AS failures`,
          [workspace, from, until, workspace, from, until, workspace, from, until]);
        const body = [
          "NIMOROS weekly security summary", "Seven days ending " + until.slice(0, 16).replace("T", " ") + " UTC", "",
          "Saved reports dated this week  " + totals.reports, "New monitoring alerts  " + totals.alerts, "Failed inspections  " + totals.failures,
          "", "Open your workspace to review the evidence. Manage weekly summaries in Integrations.",
        ].join("\n");
        await db.query(`INSERT INTO nimoros.notification_deliveries
          (workspace,id,channel,alert_id,category,version,created_at,updated_at,status,attempts,due_at)
          VALUES(?,?,'email',?,?,?,?,?,'queued',0,?) ON CONFLICT(workspace,channel,alert_id) DO NOTHING`,
          [workspace, randomUUID(), "weekly-" + until, body, String(email.version), time, time, time]);
      });
    }
  }

  async disconnect(workspace: string, kind: ChannelKind) {
    const time = new Date(this.now()).toISOString();
    return this.db.transaction(workspace, true, async db => {
      const changed = await db.query("UPDATE nimoros.notification_channels SET enabled=0, config='', updated_at=? WHERE workspace=? AND kind=? AND enabled=1 RETURNING kind", [time, workspace, kind]);
      if (!changed.length) throw new WorkspaceError("This channel is not active in your workspace.", 404);
      await this.cancelPending(db, workspace, kind, time);
    });
  }

  async retry(workspace: string, id: string) {
    const time = new Date(this.now()).toISOString();
    const rows = await this.db.query(`UPDATE nimoros.notification_deliveries SET status='queued', attempts=0, due_at=?, updated_at=?, lease=NULL, detail=NULL
      WHERE workspace=? AND id=? AND status='failed' AND EXISTS (SELECT 1 FROM nimoros.notification_channels c
        WHERE c.workspace=notification_deliveries.workspace AND c.kind=notification_deliveries.channel AND c.version=notification_deliveries.version AND c.enabled=1) RETURNING id`, [time,time,workspace,id]);
    if (!rows.length) throw new WorkspaceError("This delivery cannot be retried with the current settings.", 409);
  }

  private async process(workspace: string, id: string) {
    const time = new Date(this.now()).toISOString();
    const lease = randomUUID();
    const job = await this.db.transaction(workspace, true, async db => {
      const [row] = await db.query(`UPDATE nimoros.notification_deliveries SET status='sending', attempts=attempts+1, lease=?, due_at=?, updated_at=?
        WHERE workspace=? AND id=? AND status IN ('queued','sending') AND due_at<=? RETURNING channel, category, version, attempts, created_at, alert_id`,
        [lease, new Date(this.now() + 60_000).toISOString(), time, workspace, id, time]);
      if (!row) return;
      const [channel] = await db.query("SELECT config FROM nimoros.notification_channels WHERE workspace=? AND kind=? AND version=? AND enabled=1", [workspace, String(row.channel), String(row.version)]);
      return { kind: row.channel as ChannelKind, category: String(row.category), weekly: String(row.alert_id).startsWith("weekly-"),
        version: String(row.version), config: channel?.config as string | undefined,
        attempts: Number(row.attempts), createdAt: String(row.created_at) };
    });
    if (!job) return false;
    let status: DeliveryState["status"] = "failed";
    let detail: string | null = null;
    let delay = Math.min(3600, 15 * 2 ** Math.min(8, job.attempts - 1));
    if (!job.config) { status = "cancelled"; detail = "Channel settings changed"; }
    else if (job.attempts > 5) { detail = "Retry limit reached"; }
    else {
      let config: ChannelConfig | undefined;
      try { if (this.key) config = decrypt(this.key, workspace + "/" + job.kind + "/" + job.version, job.kind, job.config); }
      catch { /* Credentials and error details never enter history or logs. */ }
      if (!config) detail = "Channel configuration could not be decrypted";
      else {
        try {
          const result = await this.send(buildDelivery(config, id, job.category, job.createdAt, job.weekly));
          if (result.status >= 200 && result.status < 300) status = "sent";
          else {
            detail = result.status >= 300 && result.status < 400 ? "Destination redirect blocked" : "Provider returned HTTP " + Number(result.status);
            if ([408, 425, 429].includes(result.status) || result.status >= 500) {
              status = job.attempts < 5 ? "queued" : "failed";
              if (result.retryAfter) delay = Math.min(86400, Math.max(delay, result.retryAfter));
            }
          }
        } catch (error) {
          detail = error instanceof WorkspaceError && error.status === 400 ? "Destination address blocked" : "Connection failed or timed out";
          if (detail !== "Destination address blocked" && job.attempts < 5) status = "queued";
        }
      }
    }
    await this.db.query("UPDATE nimoros.notification_deliveries SET status=?, detail=?, updated_at=?, due_at=?, lease=NULL WHERE workspace=? AND id=? AND lease=? AND status='sending'",
      [status, detail, new Date(this.now()).toISOString(), new Date(this.now() + delay * 1000).toISOString(), workspace, id, lease]);
    return true;
  }

  async runOnce() {
    await this.scheduleDigests();
    const candidates = await this.db.query(`SELECT workspace,id FROM nimoros.notification_deliveries WHERE status IN ('queued','sending') AND due_at<=?
      ORDER BY due_at, id LIMIT 16`, [new Date(this.now()).toISOString()]);
    let processed = 0;
    for (let start = 0; start < candidates.length; start += 2) {
      const results = await Promise.all(candidates.slice(start, start + 2).map(row => this.process(String(row.workspace), String(row.id))));
      processed += results.filter(Boolean).length;
    }
    return processed;
  }
}

export function getNotificationStore() { return new NotificationStore(getWorkspaceDatabase()); }
export function runNotificationTick() { return getNotificationStore().runOnce(); }
