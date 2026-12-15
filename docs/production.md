# NIMOROS deployment and recovery

The web server, inspection worker and scheduler use one PostgreSQL database. Run Node 24 with worker threads enabled. The web process handles ZIP analysis and public preview scans. A separate worker finishes repository inspections after a browser closes.

## Before sending traffic

1. Set `NIMOROS_SITE_URL` to the public HTTPS origin at build and runtime. A bare domain such as `inspect.example.org` resolves to `https://inspect.example.org`. Configure the [sign-in callback](accounts.md#connect-supabase-auth) and rebuild after changing the domain. For a guest-only deployment without a domain, leave both site URL variables blank. Supply `NIMOROS_SUPPORT_EMAIL` at build time for the public privacy page. Keep server credentials in the deployment secret store. Keep `DIRECT_URL` with the migration runner.
2. Use `DATABASE_URL` for the application. Production requires a database unless a local SQLite path was explicitly configured. Set `GITHUB_TOKEN` for interactive repository lookups. Public visibility checks use anonymous GitHub access. Configure [Supabase sign-in](accounts.md) and verify a new and returning account on staging. A confirmed identity is required for team access and directory API keys.
3. Take a protected backup. For an installation with the existing monitoring, Explorer and ratings schema, run `npm run db:migrate -- --launch-only`. For a clean database, run `npm run db:migrate`. Run `npm run db:check` against the runtime role. Migrations add private tables in the nimoros schema and revoke public API access.
4. Build and verify from the project root.

```sh
npm ci --legacy-peer-deps
npm run lint
npm run typecheck
npm test
npm run test:postgres
npm run build
npm run test:browser
npm run release:check
```

The PostgreSQL suite creates a temporary cluster and restores a synthetic backup into a second database. Set `NIMOROS_PG_BIN` to the PostgreSQL binaries directory if needed. The browser suite uses its own local storage and synthetic provider responses. Live provider checks are separate.

## Running the service

With Docker Compose, supply a runtime-only `.env` and a unique `NIMOROS_IMAGE_TAG`. Run migrations before bringing up the services. The image excludes local environment files, SQLite databases and backups. Use an HTTPS reverse proxy in front of the loopback web port.

```sh
docker compose config --quiet
docker compose build web
docker compose up -d --wait
```

Without Compose, supervise `npm start`, `npm run worker` and `node scripts/schedule.mjs` as separate processes from the project root. The last command runs monitoring every minute and GitHub App checks when enabled. Use only one scheduling mechanism. Read [monitoring](monitoring.md) for cron alternatives, weekly email and notification setup.

Allow 16 MiB plus multipart overhead for ZIPs and sufficient time for worker execution. Test a full size upload on the intended hosting platform. Configure the proxy to overwrite the host, forwarded protocol and real IP headers. Enable `NIMOROS_TRUST_PROXY=1` only behind that trusted proxy. Shared database counters apply per workspace and across the installation. A trusted IP header adds a client-address limit. Clients should respect HTTP 429 and Retry-After. Malware and private-source reviews should stay local when upload is inappropriate.

## Verify the public domain

The Docker build excludes local environment files. Set `NIMOROS_SITE_URL` in the hosting service as well. When building the image directly, pass it with `--build-arg NIMOROS_SITE_URL` from an exported environment variable and supply the same variable to the running container. Compose passes both values from `.env`.

Verify that HTTPS serves the correct certificate and that the homepage canonical URL, social image, `/robots.txt`, and `/sitemap.xml` use the configured domain. The sitemap contains only the public landing, analysis, explorer, documentation, and privacy pages. Check a published snapshot's share link and Markdown badge. With no domain configured, sharing uses the current browser origin and the sitemap is empty.

## Health, alerts and releases

- Check `/api/health` for liveness. Use `/api/health?ready=1` for database readiness and required worker heartbeats. Set `NIMOROS_REQUIRED_WORKERS=inspections,monitor` on the web service. A stale or missing heartbeat returns 503 after three minutes. Set `NIMOROS_RELEASE_SHA` to the deployed 40-character Git revision for release verification.
- Alert on readiness failures, sustained HTTP errors, old pending jobs, overdue watches, GitHub cooldowns and failed notifications. Send structured request errors to the server log collector or set `NIMOROS_ERROR_ENDPOINT` to a trusted HTTPS receiver. Events contain the source, route pattern and timestamp. Request bodies, exception messages and credentials are excluded.
- The public repository runs the `verify` job for pull requests. The manual release job runs only in a private repository on `main`. Store deployment credentials in that repository's production environment. Hosting providers can trigger builds independently of GitHub Actions. Connect the production service to the private repository and check the source branch before merging public contributions.
- The checks build a Docker image without a public origin. The optional manual release job needs a reachable HTTPS origin to verify readiness and the deployed revision. Enable it once you have a domain. Protect the GitHub production environment, set its `NIMOROS_SITE_URL` variable and configure its `NIMOROS_DEPLOY_HOOK` secret with a trusted HTTPS hook that accepts a JSON commit field and deploys that exact revision.
- For rollback, pause the rollout, restore the previous compatible web and worker images together and check readiness. Preserve the additive tables. Stop writers before any database recovery.

## Backups and restoration

Enable managed database backups with retention appropriate to the deployment. For an additional application-only archive, schedule `npm run db:backup` from an operations host with matching PostgreSQL client tools, `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, protected `PGPASSFILE`, and an absolute `NIMOROS_BACKUP_DIR` outside the checkout. For remote backups supply `PGSSLMODE=verify-full` and a trusted root certificate. The script writes a private custom-format dump. Use an encrypted volume, restrict access and apply a rotation policy. Store the notification encryption key separately.

Restore only into a new isolated database. Create the `nimoros` schema first. Use `pg_restore --no-owner --no-privileges --exit-on-error --dbname=restore_test path/to/backup.dump` with connection settings pointing to that database. Run the full migration to reapply privacy grants and verify with `db:check`. Sessions and temporary challenges must be reissued. Confirm report counts, account ownership and role visibility. Reconcile deletions, revocations, withdrawals, scheduled deliveries and pending jobs since the backup before restarting workers or serving public pages. Keep recovery drills separate from production credentials.

## Public directory and community

From Settings, a signed-in user can create up to three API keys. Only the digest is stored. A key is shown once. Revoke it from Settings. Send the bearer token in the Authorization header to `GET /api/v1/skills?q=postgres&page=1`. Pages contain 20 public entries with pinned source URLs, repository fork counts, skill install counts when available and aggregate ratings. The limit is 60 requests per workspace per minute, subject to shared service limits. No personal votes or private inspections are returned.

A publisher badge requires verified organization metadata from GitHub. Author names declared in source are separate. Users can save skills, report concerns privately or withdraw them. Review concerns regularly through a restricted operator connection. The query below groups reasons without listing individual workspaces.

```sql
SELECT skill, reason, COUNT(*) AS reports, MAX(created_at) AS latest
FROM nimoros.community_reports
GROUP BY skill, reason
ORDER BY latest DESC;
```

Review reports against the pinned public source before taking action. Use the operator contact on `/privacy` for takedown requests. Ratings are one vote per workspace. A rating or a low static score cannot establish safety.

## Data lifecycle and scale

Settings supports individual report removal, whole-workspace deletion and opt-in expiration after 7, 30, 90 or 365 days. The monitor processes due records in bounded batches. A new retention policy allows one full period before its first cleanup. Linked watches, reviews, comparisons and publications are removed with the report. User-edited project metadata stays until workspace deletion. External copies and provider identities have separate lifecycles.

The browser caches compact history pages of 20 reports and fetches full evidence when needed. Dashboard totals still use summaries across the history. Load test representative large workspaces before expanding capacity. The original unversioned workspace endpoint remains available to existing clients.
