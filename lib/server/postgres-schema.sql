CREATE SCHEMA IF NOT EXISTS nimoros;
REVOKE ALL ON SCHEMA nimoros FROM PUBLIC;

CREATE TABLE IF NOT EXISTS nimoros.workspaces (
  id text PRIMARY KEY,
  revision bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS nimoros.projects (
  workspace text NOT NULL REFERENCES nimoros.workspaces (id),
  id text NOT NULL,
  data text NOT NULL,
  policy text,
  PRIMARY KEY (workspace, id)
);

-- Move the original relation so its rows, OID, constraints and dependents stay intact.
DO $reports$
DECLARE
  old_relation regclass := to_regclass('nimoros.reports');
  target regclass := to_regclass('public.reports');
BEGIN
  IF target IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_constraint fk ON fk.conrelid = c.oid
      WHERE c.oid = target AND c.relkind = 'r' AND fk.contype = 'f'
        AND fk.confrelid = 'nimoros.projects'::regclass
        AND obj_description(c.oid, 'pg_class') = 'Nimoros workspace inspection reports.'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'NM001', MESSAGE = 'public.reports is already used by another relation.';
    END IF;
    IF old_relation IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_rewrite r ON r.ev_class = c.oid AND r.rulename = '_RETURN'
      JOIN pg_depend d ON d.classid = 'pg_rewrite'::regclass AND d.objid = r.oid
      WHERE c.oid = old_relation AND c.relkind = 'v'
        AND d.refclassid = 'pg_class'::regclass AND d.refobjid = target
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'NM002', MESSAGE = 'nimoros.reports is not the expected compatibility view.';
    END IF;
  ELSE
    IF old_relation IS NULL THEN
      CREATE TABLE nimoros.reports (
        workspace text NOT NULL,
        id text NOT NULL,
        project text NOT NULL,
        created_at text NOT NULL,
        data text NOT NULL,
        decision text,
        PRIMARY KEY (workspace, id),
        FOREIGN KEY (workspace, project) REFERENCES nimoros.projects (workspace, id)
      );
    ELSIF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_constraint fk ON fk.conrelid = c.oid
      WHERE c.oid = old_relation AND c.relkind = 'r' AND fk.contype = 'f'
        AND fk.confrelid = 'nimoros.projects'::regclass
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'NM002', MESSAGE = 'nimoros.reports is not the expected legacy table.';
    END IF;
    CREATE INDEX IF NOT EXISTS reports_by_date ON nimoros.reports (workspace, created_at DESC);
    ALTER TABLE nimoros.reports SET SCHEMA public;
    COMMENT ON TABLE public.reports IS 'Nimoros workspace inspection reports.';
  END IF;
END
$reports$;

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reports FROM PUBLIC;

-- Older deployments can still read and save reports using the original qualified name.
CREATE OR REPLACE VIEW nimoros.reports AS
  SELECT workspace, id, project, created_at, data, decision FROM public.reports;
DO $view_security$
BEGIN
  IF current_setting('server_version_num')::integer >= 150000 THEN
    ALTER VIEW nimoros.reports SET (security_invoker = true);
  END IF;
END
$view_security$;

CREATE TABLE IF NOT EXISTS nimoros.policy_versions (
  workspace text NOT NULL,
  project text NOT NULL,
  version integer NOT NULL,
  data text NOT NULL,
  saved_at text,
  PRIMARY KEY (workspace, project, version),
  FOREIGN KEY (workspace, project) REFERENCES nimoros.projects (workspace, id)
);

CREATE TABLE IF NOT EXISTS nimoros.workspace_preferences (
  workspace text PRIMARY KEY REFERENCES nimoros.workspaces (id),
  data text NOT NULL
);

CREATE TABLE IF NOT EXISTS nimoros.workspace_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace text NOT NULL REFERENCES nimoros.workspaces (id),
  created_at text NOT NULL,
  data text NOT NULL,
  sqlite_id bigint,
  UNIQUE (workspace, sqlite_id)
);
CREATE INDEX IF NOT EXISTS workspace_activity_date ON nimoros.workspace_activity (workspace, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS nimoros.scan_jobs (
  workspace text NOT NULL REFERENCES nimoros.workspaces (id),
  id text NOT NULL,
  status text NOT NULL,
  updated_at text NOT NULL,
  data text NOT NULL,
  PRIMARY KEY (workspace, id)
);
CREATE INDEX IF NOT EXISTS scan_jobs_date ON nimoros.scan_jobs (workspace, updated_at DESC);

CREATE TABLE IF NOT EXISTS nimoros.finding_reviews (
  workspace text NOT NULL,
  report text NOT NULL,
  finding text NOT NULL,
  data text NOT NULL,
  PRIMARY KEY (workspace, report, finding),
  FOREIGN KEY (workspace, report) REFERENCES public.reports (workspace, id)
);

CREATE TABLE IF NOT EXISTS nimoros.comparisons (
  workspace text NOT NULL REFERENCES nimoros.workspaces (id),
  id text NOT NULL,
  data text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (workspace, id)
);

CREATE TABLE IF NOT EXISTS nimoros.access_baselines (
  workspace text NOT NULL,
  scope_key text NOT NULL,
  report text NOT NULL,
  selected_at text NOT NULL,
  PRIMARY KEY (workspace, scope_key),
  FOREIGN KEY (workspace, report) REFERENCES public.reports (workspace, id)
);

-- BEGIN features-only migration
CREATE TABLE IF NOT EXISTS nimoros.inventory_pairings (
  workspace TEXT PRIMARY KEY REFERENCES nimoros.workspaces(id),
  code_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS nimoros.inventory_devices (
  workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id),
  id TEXT NOT NULL, token_hash TEXT UNIQUE, created_at TEXT NOT NULL,
  last_sync TEXT, revoked_at TEXT, PRIMARY KEY (workspace, id)
);
CREATE TABLE IF NOT EXISTS nimoros.installed_inventories (
  workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id),
  device_id TEXT NOT NULL, observed_at TEXT NOT NULL, saved_at TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (workspace, device_id)
);
CREATE INDEX IF NOT EXISTS inventory_sync_date ON nimoros.installed_inventories(workspace, saved_at DESC);


  CREATE TABLE IF NOT EXISTS nimoros.watch_subscriptions (
    workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id), id TEXT NOT NULL,
    paused INTEGER NOT NULL, generation INTEGER NOT NULL, due_at TEXT NOT NULL,
    lease_until TEXT, lease_token TEXT, data TEXT NOT NULL,
    PRIMARY KEY(workspace,id)
  );
  CREATE INDEX IF NOT EXISTS watches_due ON nimoros.watch_subscriptions(paused,due_at,lease_until);
  CREATE TABLE IF NOT EXISTS nimoros.monitor_alerts (
    workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id), id TEXT NOT NULL,
    created_at TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(workspace,id)
  );
  CREATE INDEX IF NOT EXISTS monitor_alerts_date ON nimoros.monitor_alerts(workspace,created_at DESC);

CREATE TABLE IF NOT EXISTS nimoros.notification_channels (
    workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id), kind TEXT NOT NULL, version TEXT NOT NULL,
    config TEXT NOT NULL, enabled INTEGER NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY(workspace, kind)
  );
  CREATE TABLE IF NOT EXISTS nimoros.notification_deliveries (
    workspace TEXT NOT NULL, id TEXT NOT NULL, channel TEXT NOT NULL, alert_id TEXT NOT NULL,
    category TEXT NOT NULL, version TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    status TEXT NOT NULL, attempts INTEGER NOT NULL, due_at TEXT NOT NULL, lease TEXT, detail TEXT,
    PRIMARY KEY(workspace, id), UNIQUE(workspace, channel, alert_id),
    FOREIGN KEY(workspace, channel) REFERENCES nimoros.notification_channels(workspace, kind)
  );
  CREATE INDEX IF NOT EXISTS notification_pending ON nimoros.notification_deliveries(status, due_at);
  CREATE INDEX IF NOT EXISTS notification_history ON nimoros.notification_deliveries(workspace, created_at DESC);


  CREATE TABLE IF NOT EXISTS nimoros.github_bind_codes (
    workspace TEXT PRIMARY KEY REFERENCES nimoros.workspaces(id), code_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS nimoros.github_bindings (
    workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id), id TEXT NOT NULL, installation_id TEXT NOT NULL, repository_id TEXT NOT NULL,
    data TEXT NOT NULL, PRIMARY KEY(workspace,id), UNIQUE(installation_id,repository_id)
  );
  CREATE TABLE IF NOT EXISTS nimoros.github_deliveries (
    delivery TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id), received_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS nimoros.github_pr_checks (
    workspace TEXT NOT NULL, id TEXT NOT NULL, binding TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, lease_until TEXT,
    lease_token TEXT, attempts INTEGER NOT NULL, due_at TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY(workspace,id), FOREIGN KEY(workspace,binding) REFERENCES nimoros.github_bindings(workspace,id)
  );
  CREATE INDEX IF NOT EXISTS github_check_queue ON nimoros.github_pr_checks(status,due_at,lease_until);
  CREATE INDEX IF NOT EXISTS github_check_history ON nimoros.github_pr_checks(workspace,created_at DESC);

-- A partial migration skips the schema-wide revocations at the end of this file.
DO $feature_privacy$
DECLARE
  api_role text;
  feature_tables CONSTANT text := 'nimoros.inventory_pairings, nimoros.inventory_devices,
    nimoros.installed_inventories, nimoros.watch_subscriptions, nimoros.monitor_alerts,
    nimoros.notification_channels, nimoros.notification_deliveries, nimoros.github_bind_codes,
    nimoros.github_bindings, nimoros.github_deliveries, nimoros.github_pr_checks';
BEGIN
  EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC', feature_tables);
  FOR api_role IN SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON TABLE %s FROM %I', feature_tables, api_role);
  END LOOP;
END
$feature_privacy$;
-- END features-only migration

-- BEGIN explorer-only migration
  CREATE TABLE IF NOT EXISTS nimoros.explorer_previews (
    workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id), report TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL, public_id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(workspace,report)
  );
  CREATE TABLE IF NOT EXISTS nimoros.explorer_snapshots (
    id TEXT PRIMARY KEY, repository TEXT NOT NULL, directory TEXT NOT NULL,
    revision TEXT NOT NULL, scanned_at TEXT NOT NULL, published_at TEXT NOT NULL, severity TEXT NOT NULL,
    coverage TEXT NOT NULL, data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS explorer_search_date ON nimoros.explorer_snapshots(scanned_at DESC,id);
  CREATE INDEX IF NOT EXISTS explorer_history ON nimoros.explorer_snapshots(repository,directory,scanned_at DESC,id);
  CREATE TABLE IF NOT EXISTS nimoros.explorer_owners (
    workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id), report TEXT NOT NULL,
    public_id TEXT NOT NULL UNIQUE REFERENCES nimoros.explorer_snapshots(id) ON DELETE CASCADE,
    PRIMARY KEY(workspace,report)
  );
  CREATE TABLE IF NOT EXISTS nimoros.explorer_facets (
    snapshot TEXT NOT NULL REFERENCES nimoros.explorer_snapshots(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(snapshot,kind,value)
  );
  CREATE INDEX IF NOT EXISTS explorer_facets_value ON nimoros.explorer_facets(kind,value,snapshot);

REVOKE ALL ON TABLE nimoros.explorer_previews, nimoros.explorer_snapshots,
  nimoros.explorer_owners, nimoros.explorer_facets FROM PUBLIC;
DO $explorer_privacy$
DECLARE
  api_role text;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON TABLE nimoros.explorer_previews, nimoros.explorer_snapshots,
      nimoros.explorer_owners, nimoros.explorer_facets FROM %I', api_role);
  END LOOP;
END
$explorer_privacy$;
-- END explorer-only migration

-- BEGIN ratings-only migration
CREATE TABLE IF NOT EXISTS nimoros.skill_ratings (
  skill text NOT NULL,
  workspace text NOT NULL REFERENCES nimoros.workspaces(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  PRIMARY KEY (skill, workspace)
);
CREATE INDEX IF NOT EXISTS skill_ratings_workspace ON nimoros.skill_ratings(workspace);

-- The API returns aggregates and the requesting workspace's own vote only.
REVOKE ALL ON TABLE nimoros.skill_ratings FROM PUBLIC;
DO $ratings_privacy$
DECLARE
  api_role text;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON TABLE nimoros.skill_ratings FROM %I', api_role);
  END LOOP;
END
$ratings_privacy$;
-- END ratings-only migration

-- BEGIN launch-only migration
CREATE TABLE IF NOT EXISTS nimoros.workspace_accounts (
  workspace TEXT PRIMARY KEY REFERENCES nimoros.workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL UNIQUE, claimed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS nimoros.team_members (
  workspace TEXT NOT NULL REFERENCES nimoros.workspace_accounts(workspace) ON DELETE CASCADE,
  member TEXT NOT NULL REFERENCES nimoros.workspace_accounts(workspace) ON DELETE CASCADE,
  id TEXT UNIQUE NOT NULL, label TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('viewer','editor')),
  PRIMARY KEY(workspace,member)
);
CREATE TABLE IF NOT EXISTS nimoros.team_invites (
  workspace TEXT NOT NULL REFERENCES nimoros.workspace_accounts(workspace) ON DELETE CASCADE,
  token_hash TEXT PRIMARY KEY, label TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('viewer','editor')), expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS nimoros.weekly_digests (
  workspace TEXT PRIMARY KEY REFERENCES nimoros.workspaces(id) ON DELETE CASCADE, next_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS digests_due ON nimoros.weekly_digests(next_at);
CREATE TABLE IF NOT EXISTS nimoros.workspace_sessions (
  token_hash TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES nimoros.workspace_accounts(workspace) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_workspace ON nimoros.workspace_sessions(workspace);
CREATE TABLE IF NOT EXISTS nimoros.inspection_runs (
  workspace TEXT NOT NULL, job TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, lease_until TEXT,
  lease_token TEXT, retry_at TEXT, PRIMARY KEY(workspace,job),
  FOREIGN KEY(workspace,job) REFERENCES nimoros.scan_jobs(workspace,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS scan_jobs_dispatch ON nimoros.scan_jobs(status,updated_at);
CREATE TABLE IF NOT EXISTS nimoros.worker_heartbeats (worker TEXT PRIMARY KEY, checked_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS nimoros.request_limits (
  bucket TEXT PRIMARY KEY, expires_at BIGINT NOT NULL, used INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS limits_expiry ON nimoros.request_limits(expires_at);
CREATE TABLE IF NOT EXISTS nimoros.report_retention (
  workspace TEXT PRIMARY KEY REFERENCES nimoros.workspaces(id) ON DELETE CASCADE, days INTEGER NOT NULL CHECK(days IN (7,30,90,365)),
  enabled_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS nimoros.skill_bookmarks (
  workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id) ON DELETE CASCADE, skill TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(workspace, skill)
);
CREATE TABLE IF NOT EXISTS nimoros.community_reports (
  workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id) ON DELETE CASCADE, skill TEXT NOT NULL, reason TEXT NOT NULL,
  created_at TEXT NOT NULL, PRIMARY KEY(workspace,skill)
);
CREATE TABLE IF NOT EXISTS nimoros.developer_keys (
  workspace TEXT NOT NULL REFERENCES nimoros.workspaces(id) ON DELETE CASCADE, id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(workspace,id)
);

REVOKE ALL ON TABLE nimoros.workspace_accounts, nimoros.workspace_sessions, nimoros.inspection_runs, nimoros.worker_heartbeats, nimoros.request_limits, nimoros.weekly_digests, nimoros.team_members, nimoros.team_invites, nimoros.report_retention, nimoros.skill_bookmarks, nimoros.community_reports, nimoros.developer_keys FROM PUBLIC;
DO $launch_privacy$
DECLARE api_role text;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON TABLE nimoros.workspace_accounts, nimoros.workspace_sessions, nimoros.inspection_runs, nimoros.worker_heartbeats, nimoros.request_limits, nimoros.weekly_digests, nimoros.team_members, nimoros.team_invites, nimoros.report_retention, nimoros.skill_bookmarks, nimoros.community_reports, nimoros.developer_keys FROM %I',api_role);
  END LOOP;
END
$launch_privacy$;
-- END launch-only migration

REVOKE ALL ON ALL TABLES IN SCHEMA nimoros FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA nimoros FROM PUBLIC;
DO $privacy$
DECLARE
  api_role text;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.reports FROM %I', api_role);
    EXECUTE format('REVOKE ALL ON SCHEMA nimoros FROM %I', api_role);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA nimoros FROM %I', api_role);
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA nimoros FROM %I', api_role);
  END LOOP;
END
$privacy$;
