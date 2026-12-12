export const explorerSchema = `
  CREATE TABLE IF NOT EXISTS explorer_previews (
    workspace TEXT NOT NULL REFERENCES workspaces(id), report TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL, public_id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(workspace,report)
  );
  CREATE TABLE IF NOT EXISTS explorer_snapshots (
    id TEXT PRIMARY KEY, repository TEXT NOT NULL, directory TEXT NOT NULL,
    revision TEXT NOT NULL, scanned_at TEXT NOT NULL, published_at TEXT NOT NULL, severity TEXT NOT NULL,
    coverage TEXT NOT NULL, data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS explorer_search_date ON explorer_snapshots(scanned_at DESC,id);
  CREATE INDEX IF NOT EXISTS explorer_history ON explorer_snapshots(repository,directory,scanned_at DESC,id);
  CREATE TABLE IF NOT EXISTS explorer_owners (
    workspace TEXT NOT NULL REFERENCES workspaces(id), report TEXT NOT NULL,
    public_id TEXT NOT NULL UNIQUE REFERENCES explorer_snapshots(id) ON DELETE CASCADE,
    PRIMARY KEY(workspace,report)
  );
  CREATE TABLE IF NOT EXISTS explorer_facets (
    snapshot TEXT NOT NULL REFERENCES explorer_snapshots(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(snapshot,kind,value)
  );
  CREATE INDEX IF NOT EXISTS explorer_facets_value ON explorer_facets(kind,value,snapshot);
`;
