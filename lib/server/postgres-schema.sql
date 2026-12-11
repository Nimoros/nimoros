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
