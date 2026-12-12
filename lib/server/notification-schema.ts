export const notificationSQLiteSchema = `
  CREATE TABLE IF NOT EXISTS notification_channels (
    workspace TEXT NOT NULL REFERENCES workspaces(id), kind TEXT NOT NULL, version TEXT NOT NULL,
    config TEXT NOT NULL, enabled INTEGER NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY(workspace, kind)
  );
  CREATE TABLE IF NOT EXISTS notification_deliveries (
    workspace TEXT NOT NULL, id TEXT NOT NULL, channel TEXT NOT NULL, alert_id TEXT NOT NULL,
    category TEXT NOT NULL, version TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    status TEXT NOT NULL, attempts INTEGER NOT NULL, due_at TEXT NOT NULL, lease TEXT, detail TEXT,
    PRIMARY KEY(workspace, id), UNIQUE(workspace, channel, alert_id),
    FOREIGN KEY(workspace, channel) REFERENCES notification_channels(workspace, kind)
  );
  CREATE INDEX IF NOT EXISTS notification_pending ON notification_deliveries(status, due_at);
  CREATE INDEX IF NOT EXISTS notification_history ON notification_deliveries(workspace, created_at DESC);
`;
