export const launchSchema = `
CREATE TABLE IF NOT EXISTS workspace_accounts (
  workspace TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL UNIQUE, claimed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS team_members (
  workspace TEXT NOT NULL REFERENCES workspace_accounts(workspace) ON DELETE CASCADE,
  member TEXT NOT NULL REFERENCES workspace_accounts(workspace) ON DELETE CASCADE,
  id TEXT UNIQUE NOT NULL, label TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('viewer','editor')),
  PRIMARY KEY(workspace,member)
);
CREATE TABLE IF NOT EXISTS team_invites (
  workspace TEXT NOT NULL REFERENCES workspace_accounts(workspace) ON DELETE CASCADE,
  token_hash TEXT PRIMARY KEY, label TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('viewer','editor')), expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS weekly_digests (
  workspace TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, next_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS digests_due ON weekly_digests(next_at);
CREATE TABLE IF NOT EXISTS workspace_sessions (
  token_hash TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspace_accounts(workspace) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_workspace ON workspace_sessions(workspace);
CREATE TABLE IF NOT EXISTS inspection_runs (
  workspace TEXT NOT NULL, job TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, lease_until TEXT,
  lease_token TEXT, retry_at TEXT, PRIMARY KEY(workspace,job),
  FOREIGN KEY(workspace,job) REFERENCES scan_jobs(workspace,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS scan_jobs_dispatch ON scan_jobs(status,updated_at);
CREATE TABLE IF NOT EXISTS worker_heartbeats (worker TEXT PRIMARY KEY, checked_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS request_limits (
  bucket TEXT PRIMARY KEY, expires_at BIGINT NOT NULL, used INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS limits_expiry ON request_limits(expires_at);
CREATE TABLE IF NOT EXISTS report_retention (
  workspace TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, days INTEGER NOT NULL CHECK(days IN (7,30,90,365)),
  enabled_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS skill_bookmarks (
  workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, skill TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(workspace, skill)
);
CREATE TABLE IF NOT EXISTS community_reports (
  workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, skill TEXT NOT NULL, reason TEXT NOT NULL,
  created_at TEXT NOT NULL, PRIMARY KEY(workspace,skill)
);
CREATE TABLE IF NOT EXISTS developer_keys (
  workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(workspace,id)
);
`;
