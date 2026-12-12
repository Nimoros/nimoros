// The same additive definitions run against both databases. SQLite translates
// schema-qualified table names at migration time.
export const monitorTables = `
  CREATE TABLE IF NOT EXISTS watch_subscriptions (
    workspace TEXT NOT NULL REFERENCES workspaces(id), id TEXT NOT NULL,
    paused INTEGER NOT NULL, generation INTEGER NOT NULL, due_at TEXT NOT NULL,
    lease_until TEXT, lease_token TEXT, data TEXT NOT NULL,
    PRIMARY KEY(workspace,id)
  );
  CREATE INDEX IF NOT EXISTS watches_due ON watch_subscriptions(paused,due_at,lease_until);
  CREATE TABLE IF NOT EXISTS monitor_alerts (
    workspace TEXT NOT NULL REFERENCES workspaces(id), id TEXT NOT NULL,
    created_at TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(workspace,id)
  );
  CREATE INDEX IF NOT EXISTS monitor_alerts_date ON monitor_alerts(workspace,created_at DESC);
`;
