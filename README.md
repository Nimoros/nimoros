# NIMOROS

**Access made clear.** Inspect AI skill code, trace credential use, and review what changes before you update.

## Community contributions

Fork [Nimoros/nimoros](https://github.com/Nimoros/nimoros) and submit a pull request against `main`. See [CONTRIBUTING.md](CONTRIBUTING.md) for local checks and the review process. Report suspected vulnerabilities through [SECURITY.md](SECURITY.md).

Maintainers can use the [private integration guide](docs/maintainer-workflow.md) to bring reviewed changes into core and share selected changes with the community.

## Production launch

See [production deployment and recovery](docs/production.md), [account linking and team access](docs/accounts.md) and [workers, retention and notifications](docs/monitoring.md). On an existing installation with the previous schema, run `npm run db:migrate -- --launch-only`. Check the database with `npm run db:check`. You can leave `NIMOROS_SITE_URL` blank for a guest-only deployment.

The directory API, bookmarks and private skill reports use the same workspace as Explore. The owner can manage retention, deletion, recovery and API keys from Settings.

## Implemented features

- **Analyze a skill.** Open `/analyze`, paste a public GitHub repository URL or attach a source ZIP up to 16 MiB, and open the saved inspection report. The analyzer reads the supported source files without executing the skill.
- **Overview and inspection activity.** See open findings, saved inspections, and active projects. The bar chart counts saved inspections over 24 hours, 7 days, 30 days, or 90 days. Hover, tap, or use the arrow keys to read an interval’s dates and exact count. Sample reports are excluded.
- **GitHub and local inspections.** Inspect a public repository at a branch, tag, or commit, optionally scoped to a skill directory. Follow the job’s progress, cancel it, or retry a failed inspection. The local CLI can inspect a directory, check a policy, and compare two reports.
- **Report search and review.** Find reports by project, source, severity, policy result, coverage, review status, or date. Follow a finding from the interactive access map to its file, line, and redacted evidence. Record review decisions on individual findings or the whole report.
- **Project policies and baselines.** Version per-project rules for operations and credential use. Choose a reviewed snapshot as the access baseline for a source and directory. Open **Overview → Review queue → Access changes** to see what appeared, changed, or disappeared in the latest comparable inspection.
- **Monitoring and alerts.** Watch a reviewed branch, tag, or latest stable release. The persistent worker compares commits, groups changes, and delivers opt-in notifications. Run `npm run monitor:once` regularly from the configured checkout. Find scheduler, backup and recovery details in [Monitoring](docs/monitoring.md).
- **Security analyst.** Open Explain on a saved report or comparison. Local answers cite evidence by file and line. Optional model ranking requires explicit consent for each request. See [Analyst setup and data handling](docs/analyst.md).
- **Public explorer.** Share an independently rescanned public GitHub commit after reviewing and confirming the exact projection. Explore published versions, compare evidence and embed a commit-specific badge. [Publication and withdrawal](docs/public-explorer.md).
- **Local isolated execution.** Explicitly approved `skill.wasm` modules can run in the optional WebAssembly backend. The local CLI enforces resource limits, mediates individual requests and records activity. `/app/runtime` opens its redacted audit export in browser memory. [Runtime setup and fixture walkthrough](docs/runtime.md).
- **Workspace access map.** Search by credential, skill, project, or destination. Follow a path to the request, placement and evidence on its specific snapshot or device.
- **Report import and export.** Preview a JSON report in the browser, then choose whether to save it to the workspace. Export findings, evidence, and review decisions as JSON or Markdown.
- **Workspace activity and preferences.** Browse inspection, policy, review, and export history. Choose a light, dark, or system theme and set table density, results per page, and the default export format.
- **Website and documentation.** The Next.js landing page features an interactive sky hero. The documentation at `/docs` covers the inspection workflow, supported checks, and how to interpret findings. Dashboard forms use the available width and adapt to mobile screens.

## Run locally

Use Node.js 22.13 or later.

```bash
npm ci --legacy-peer-deps
npm run dev -- --hostname 127.0.0.1
```

Open the local workspace at `http://127.0.0.1:3000/app`. Choose **Inspect** and enter a public GitHub repository, ref, and optional skill directory. The app queues the inspection, downloads the pinned commit, and passes the source inventory to its bundled Node worker. Each report records the requested ref, resolved commit, policy version, findings, and coverage.

After a second inspection of the same source and directory, open **Compare versions** to review the two snapshots side by side. For ongoing baseline reviews, the saved report’s **Changes** section keeps the comparison available after a decision.

## Local CLI and samples

### Inspect installed skills

Run the bundled CLI with `npm run nimoros --`.
Run `roots` to list supported agent layouts. The default scan uses project
roots. Add `--global` to include personal roots, or repeat `--path` to
authorize specific directories. A local scan reads files as data and works
offline.

```sh
npm run nimoros -- scan --path samples/market-reader/v1 --json --out inventory.json
npm run nimoros -- approve --path samples/market-reader/v1
# Review the evidence and substitute the digest printed by the preview.
npm run nimoros -- approve --path samples/market-reader/v1 --digest <reviewed-digest> --confirm
npm run nimoros -- verify --path samples/market-reader/v1 --json
```

Open **Workspace → Installed skills** to preview the inventory and choose
**Save inventory**. A file import shows unverified integrity. Paired devices
can explicitly sync observations with a five-minute, single-use pairing code.
On the device, use `pair --url <workspace-origin> --code <code>`, then
`sync --file inventory.json` to preview the fields and `sync --file inventory.json
--confirm` to transmit them. Disconnect from the installed skills page or with
the CLI. Inventory includes operation names and relative file/line locations.
Source text, secret values and absolute paths stay on the device.

Local approvals and recoverable bytes live under `~/.nimoros` or an owner-only
`NIMOROS_STATE_DIR` outside the skill. Manifest v1 uses SHA-256 over
length-prefixed NFC path names in UTF-8 byte order and the SHA-256 of each
file's original bytes. Ambiguous paths, changed files, unreadable entries,
links and sensitive files make the manifest incomplete. A top-level .git
directory is excluded. File timestamps and permissions are outside the digest.
See the CLI help for `verify --watch` and the preview, confirmation, and
recovery options for `restore`. Verify returns 4 for drift or missing files,
5 for missing approval, 3 for partial checks, and 1 for an operational error.

To use a workspace review, accept a repository report after reviewing its
evidence. On its paired device, add `--from-report <inspection-id>` to the
confirmed approval command. The server checks the exact manifest digest,
workspace ownership and current review decision. The approved record includes
the repository, directory, commit, policy version and analyzer version.

Reports show declared and observed capabilities alongside policy outcomes.
Markdown instruction findings cite a file, line, rule and reference chain.
The analyzer follows bounded local Markdown references. Unreadable references
and cycles appear in coverage.

```sh
npm run nimoros -- inspect ./skill --project "My skill" --out report.json
npm run nimoros -- inspect samples/market-reader/v1 --project "Market Reader" --policy samples/market-reader/policy.json --out before.json
npm run nimoros -- inspect samples/market-reader/v1.1 --project "Market Reader" --policy samples/market-reader/policy.json --out after.json
npm run nimoros -- compare before.json after.json --out changes.json
npm run nimoros -- check samples/market-reader/v1 --policy samples/market-reader/policy.json
```

`--out` creates a new file. Choose a new path for a repeat export. Add `--format markdown` to export a readable report. The `check` command uses exit code 0 for a passing evaluation, 2 for a violation, 3 for a finding requiring review or partial coverage, and 1 for a command error.

Open the JSON output through **Inspect → Import report**. The viewer validates and redacts it in browser memory. Select **Save to workspace** for persistent storage. Use the same `--project` name across local snapshots to compare them in the viewer.

The **Inspect → Samples** tab runs the checked-in fixtures through the same engine. Market Reader v1.1 adds a request carrying the same reference to a new origin, which the sample policy denies. Sample reports and recovered historical demos are separate from workspace metrics.

## Configuration and persistence

With `DATABASE_URL` configured, the website stores GitHub inspections, ZIP results, and imported reports in PostgreSQL. To see the saved analyses in Supabase, open **Table Editor → public → reports**. Each row contains one report in its `data` column. The table has row-level security enabled. The website authorizes each request using its workspace cookie and connects with its server role. Supporting workspace tables live in the private `nimoros` schema.

```sh
npm run db:migrate
npm run db:check
```

If an existing PostgreSQL workspace is missing inventory, monitoring, notification or GitHub tables,
run `npm run db:migrate -- --features-only`, then `npm run db:check`. This creates missing feature
tables and indexes and restricts public API access to those tables. It leaves existing workspace
reports and the Explorer schema untouched.

For an existing PostgreSQL workspace missing publication tables, run
`npm run db:migrate -- --explorer-only`. To add the skill rating table, run
`npm run db:migrate -- --ratings-only`. Verify the schema with `npm run db:check`.

SQLite applies additive schema updates when opened. Back up the closed
SQLite database or use SQLite's online backup before migration. Back up a
PostgreSQL deployment before applying the transactional migration. Retry a
failed migration after resolving its reported error. For a disposable migration
test with local PostgreSQL binaries on PATH, run `npm run test:postgres`.
Set `NIMOROS_PG_BIN` if the binaries live outside PATH. The test creates its
own temporary cluster and credentials.

For an existing SQLite installation, stop the old writer before switching traffic. Run `npm run db:migrate -- --import-sqlite` to copy the configured SQLite file, or append its path to select a different file. The import preserves workspace cookies and report IDs. It can be rerun after an interruption. The supplied configuration uses the same database owner for migrations and the server connection. A separate server role needs access to the workspace tables and sequences and an appropriate role-specific policy for `public.reports`.

| Variable | Use |
|---|---|
| `DATABASE_URL` | Server-side PostgreSQL connection for all workspace reads and writes. Supabase's transaction pooler is supported. |
| `DIRECT_URL` | Direct or session-pooler connection for migrations. The migration uses `DATABASE_URL` if this value is empty. |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase API origin checked by `db:check`. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key for that API. `db:check` also accepts the spelling `NEXT_PUBLIC_SUPABASE_PUBLISABLE_KEY`. |
| `FLOWMEAD_DB_PATH` | SQLite import source or local storage path when PostgreSQL and Supabase settings are empty. Defaults to `.flowmead/workspace.sqlite`. |
| `GITHUB_TOKEN` | Optional server-side token for the public GitHub integration. |
| `NIMOROS_SITE_URL` | Optional HTTPS origin for sign-in and social preview images. Set it at build and runtime once the domain is available, then rebuild. |
| `FLOWMEAD_SITE_URL` | Legacy fallback for existing installations. Production ignores the old localhost default. |

Guest access requires the original browser cookie. Link an account in Settings for recovery across browsers. Server-side API routes authorize the workspace before reading or writing its data.

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run start -- --hostname 127.0.0.1
```

## Analysis scope

GitHub, ZIP and local inspections use the same language detection and rules. Coverage lists the file count and analysis method for each language, including tagged code blocks in `SKILL.md`. NIMOROS reads declaration arrays from `flowmead.json` or `SKILL.md` frontmatter and inventories dependency names and ranges from `package.json`.

JavaScript and TypeScript (including JSX and TSX) use syntax analysis for selected HTTP clients, environment references, Node filesystem and child process calls, and recognized messaging and wallet operations. Credential tracing follows supported local aliases and request placements. Exact origins, methods, placements, and optional header names can constrain credential uses.

Python, Java, Rust, Go, C, C++, C#, Kotlin, Ruby, PHP, Swift, shell and other languages use language-specific patterns for common access APIs. Other source languages receive general pattern checks. Findings cite the original file and line. Pattern coverage is partial and varies by language and library. Runtime values and credential flows through wrappers require manual review.

The worker inspects source as text with an empty environment. GitHub acquisition is limited to validated API and archive hosts. Reports redact string literals and original URL paths and query values. Coverage includes skipped files, parse failures, unresolved destinations and analysis limits.

## API

The same-origin `GET /api/workspace` returns a cookie-scoped workspace snapshot. Use `?job=<id>` to poll an owned job and `?sample=<collection>` to analyze a named built-in example. `POST /api/workspace` accepts typed actions for queueing and cancelling jobs, importing reports explicitly, creating and updating projects, saving policies, recording decisions and exports, saving comparisons, and changing preferences. The original synchronous inspection action remains available for compatibility.

## Roadmap

Future work includes private repository acquisition, broader data flow, MCP integrations, and team workflows.

## Public skill explorer

The [global skill directory](docs/public-explorer.md) combines public GitHub collections, descriptions and declared authors from pinned `SKILL.md` files, per-skill installs from skills.sh, and GitHub repository fork counts. Filter by publisher or sort by installs, forks, name or workspace ratings. Each workspace has one editable vote per skill. Public averages are separate from inspection results.

**Inspect** downloads the exact indexed public archive without using REST API quota for a verified directory pin. Other inspections can use the server-only `GITHUB_TOKEN`. If GitHub limits requests, the inspector shows the reset time when available. Explore labels saved revisions when it cannot refresh a collection.

Open `/explore` to search published snapshots or compare two published commits from one repository and skill directory. Open **Public sharing** on an owned, completed GitHub report. **Preview public snapshot** fetches the exact commit anonymously and scans it again with the public ruleset. Review the JSON, check the consent box, and choose **Confirm publication** before the preview expires in ten minutes. A confirmation verifies repository visibility, identity and commit again.

The public view includes observed permissions, credential categories, supported public service hosts, redacted evidence references, scan time and coverage. It marks scans older than 30 days and indicates when a newer snapshot has been published. Use the share panel to copy a commit-specific link or Markdown badge. **Withdraw snapshot** on the workspace report removes the entry, comparison access and badge. Copies already saved by a reader remain available to that reader. After restoring a database backup, reconcile withdrawals before reopening public access.

## Notification channels

Open **Integrations** to opt in to Telegram, Discord, email through Resend, or an HTTPS webhook. The local monitor worker drains the durable delivery queue on each run. In-app alerts work with these settings empty. Set `NIMOROS_NOTIFICATION_KEY` to a persistent, random 32-byte key in base64 (generate with `openssl rand -base64 32`) on both the web server and scheduler. Channel credentials and destinations are encrypted together with AES-256-GCM. Back up the key separately from the database. After a key change, enter each channel's credentials again. Disconnecting deletes the stored configuration and cancels pending deliveries.

Telegram accepts a bot token and chat ID. Discord accepts a Discord webhook URL. Email needs a Resend API key, verified sender address and recipient. Webhooks require a public HTTPS hostname on port 443 and a signing secret of 32–256 characters. The adapter checks every DNS answer, connects to a validated public IP with hostname-based TLS verification, and rejects redirects. The external payload contains an alert category. Webhook bodies also contain a random delivery ID and creation time. Verify the HMAC-SHA256 of the exact raw body against `X-Nimoros-Signature` and deduplicate `X-Nimoros-Delivery`. Resend receives the same idempotency key across retries. Telegram and Discord can receive a duplicate if a worker stops after the provider accepts a message but before the database records success.

A worker leases each queued item and attempts delivery up to five times. Rate limits and transient failures use delayed retries. In **Integrations → Delivery history**, inspect failures, disconnect or replace a destination, or retry a failed delivery for the current configuration. Changes create a new configuration version for future alerts. Provider setup references are available in the [Telegram Bot API](https://core.telegram.org/bots/api#sendmessage), [Discord webhook documentation](https://docs.discord.com/developers/resources/webhook#execute-webhook), and [Resend email API](https://resend.com/docs/api-reference/emails/send-email).

## Pull request checks and SARIF

For a server-managed installation, follow the [GitHub App setup and operator binding guide](docs/github-app.md). This also covers the webhook endpoint, required permissions and the `npm run github:once` worker.

The CLI inspects a candidate checkout as source data. It reads `.nimoros/policy.json` and optional `.nimoros/ci.json` exclusively from the trusted base checkout. A configuration file can set `scope` to a relative skill directory, `policy` to a base-relative policy file, and the booleans `failOnReview` and `failOnPartial` (both default to true). Symlinked scope or policy paths fail validation. A newly added skill is compared with an empty base when the scoped directory first appears.

```sh
npm run nimoros -- ci ../candidate --base ../base --sarif review.sarif
```

To reproduce the Market Reader update with the bundled samples, use a fresh temporary directory. The final command produces a denied verdict and exits with 2.

```sh
review_dir=$(mktemp -d)
mkdir -p "$review_dir/base/.nimoros"
cp -R samples/market-reader/v1/. "$review_dir/base/"
cp samples/market-reader/policy.json "$review_dir/base/.nimoros/policy.json"
npm run nimoros -- ci samples/market-reader/v1.1 --base "$review_dir/base" --sarif "$review_dir/review.sarif"
```

| Result | CLI exit | Behavior |
| --- | --- | --- |
| Allowed | 0 | Candidate findings comply within the evaluated scope. |
| Needs review | 3 by default | Review items can be advisory with `failOnReview: false`. |
| Denied | 2 | A violation anywhere in the candidate blocks the check. New and existing observations are counted separately. |
| Incomplete | 3 by default | Partial coverage can be advisory with `failOnPartial: false`. A blocking review or denial still applies. |
| Technical failure | 1 | Missing configuration, inaccessible required input and failed scans fail the check. |

On GitHub.com, put the workflow definition and scanner in one trusted repository. In the repository under review, call the reusable workflow from a `pull_request` workflow. Substitute your scanner repository and its reviewed full 40-character commit SHA. Keep the caller and its trusted policy under branch protection or an organization-enforced workflow rule.

```yaml
name: Review skill access
on: pull_request
permissions:
  contents: read
jobs:
  review:
    uses: OWNER/SCANNER/.github/workflows/nimoros-review.yml@REVIEWED_FULL_COMMIT_SHA
```

The reusable job checks out its own scanner commit, the PR's base commit and the exact candidate head in separate directories. It installs dependencies solely from the scanner’s lockfile with lifecycle scripts disabled. Fork candidates are read-only inputs. The workflow emits a step summary, annotations for up to 50 changed source lines, and a SARIF 2.1.0 artifact named for the candidate SHA. The worker sends no PR comments and requests no write token. Files too large for precise line alignment still receive the full static policy evaluation. This workflow uses GitHub.com workflow identity contexts. GitHub Enterprise Server installations can use the local CLI with trusted checkouts. [Workflow identity contexts](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts), [reusable workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows), [SARIF support](https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support).

A failing Actions job or GitHub App check becomes a merge requirement when a repository administrator selects its exact status check in **Settings → Branches → Branch protection → Require status checks to pass before merging**, or configures the equivalent branch ruleset. Run the check once so GitHub offers it for selection. Enable strict thresholds for review and partial coverage when those outcomes should block merges. Protect configuration and workflow edits with required reviews. [GitHub branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).
