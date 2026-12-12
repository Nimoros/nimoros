export const githubAppSchema = `
  CREATE TABLE IF NOT EXISTS github_bind_codes (
    workspace TEXT PRIMARY KEY REFERENCES workspaces(id), code_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS github_bindings (
    workspace TEXT NOT NULL REFERENCES workspaces(id), id TEXT NOT NULL, installation_id TEXT NOT NULL, repository_id TEXT NOT NULL,
    data TEXT NOT NULL, PRIMARY KEY(workspace,id), UNIQUE(installation_id,repository_id)
  );
  CREATE TABLE IF NOT EXISTS github_deliveries (
    delivery TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id), received_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS github_pr_checks (
    workspace TEXT NOT NULL, id TEXT NOT NULL, binding TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, lease_until TEXT,
    lease_token TEXT, attempts INTEGER NOT NULL, due_at TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY(workspace,id), FOREIGN KEY(workspace,binding) REFERENCES github_bindings(workspace,id)
  );
  CREATE INDEX IF NOT EXISTS github_check_queue ON github_pr_checks(status,due_at,lease_until);
  CREATE INDEX IF NOT EXISTS github_check_history ON github_pr_checks(workspace,created_at DESC);
`;
