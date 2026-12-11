# NIMOROS

**Access made clear.** Inspect AI skill code, trace credential use, and review what changes before you update.

## Implemented features

- **Analyze a skill.** Open `/analyze`, paste a public GitHub repository URL or attach a source ZIP up to 16 MiB, and open the saved inspection report. The analyzer reads the supported source files without executing the skill.
- **Overview and inspection activity.** See open findings, saved inspections, and active projects. The bar chart counts saved inspections over 24 hours, 7 days, 30 days, or 90 days. Hover, tap, or use the arrow keys to read an interval’s dates and exact count. Sample reports are excluded.
- **GitHub and local inspections.** Inspect a public repository at a branch, tag, or commit, optionally scoped to a skill directory. Follow the job’s progress, cancel it, or retry a failed inspection. The local CLI can inspect a directory, check a policy, and compare two reports.
- **Report search and review.** Find reports by project, source, severity, policy result, coverage, review status, or date. Follow a finding from the interactive access map to its file, line, and redacted evidence. Record review decisions on individual findings or the whole report.
- **Project policies and baselines.** Version per-project rules for operations and credential use. Choose a reviewed snapshot as the access baseline for a source and directory. Open **Overview → Review queue → Access changes** to see what appeared, changed, or disappeared in the latest comparable inspection.
- **Report import and export.** Preview a JSON report in the browser, then choose whether to save it to the workspace. Export findings, evidence, and review decisions as JSON or Markdown.
- **Workspace activity and preferences.** Browse inspection, policy, review, and export history. Choose a light, dark, or system theme and set table density, results per page, and the default export format.
- **Website and documentation.** The Next.js landing page features an interactive sky hero. The documentation at `/docs` covers the inspection workflow, supported checks, and how to interpret findings. Dashboard forms use the available width and adapt to mobile screens.

## Run locally

Use Node.js 22.13 or later.

```bash
npm install
npm run dev -- --hostname 127.0.0.1
```

Open the local workspace at `http://127.0.0.1:3000/app`. Choose **Inspect** and enter a public GitHub repository, ref, and optional skill directory. The app queues the inspection, downloads the pinned commit, and passes the source inventory to its bundled Node worker. Each report records the requested ref, resolved commit, policy version, findings, and coverage.

After a second inspection of the same source and directory, open **Compare versions** to review the two snapshots side by side. For ongoing baseline reviews, the saved report’s **Changes** section keeps the comparison available after a decision.

## Local CLI and samples

```sh
npm run flowmead -- inspect ./skill --project "My skill" --out report.json
npm run flowmead -- inspect samples/market-reader/v1 --project "Market Reader" --policy samples/market-reader/policy.json --out before.json
npm run flowmead -- inspect samples/market-reader/v1.1 --project "Market Reader" --policy samples/market-reader/policy.json --out after.json
npm run flowmead -- compare before.json after.json --out changes.json
npm run flowmead -- check samples/market-reader/v1 --policy samples/market-reader/policy.json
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

For an existing SQLite installation, stop the old writer before switching traffic. Run `npm run db:migrate -- --import-sqlite` to copy the configured SQLite file, or append its path to select a different file. The import preserves workspace cookies and report IDs. It can be rerun after an interruption. The supplied configuration uses the same database owner for migrations and the server connection. A separate server role needs access to the workspace tables and sequences and an appropriate role-specific policy for `public.reports`.

| Variable | Use |
|---|---|
| `DATABASE_URL` | Server-side PostgreSQL connection for all workspace reads and writes. Supabase's transaction pooler is supported. |
| `DIRECT_URL` | Direct or session-pooler connection for migrations. The migration uses `DATABASE_URL` if this value is empty. |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase API origin checked by `db:check`. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key for that API. `db:check` also accepts the spelling `NEXT_PUBLIC_SUPABASE_PUBLISABLE_KEY`. |
| `FLOWMEAD_DB_PATH` | SQLite import source or local storage path when PostgreSQL and Supabase settings are empty. Defaults to `.flowmead/workspace.sqlite`. |
| `GITHUB_TOKEN` | Optional server-side token for the public GitHub integration. |
| `FLOWMEAD_SITE_URL` | Optional absolute origin for sharing metadata. The default is `http://localhost:3000`. |

Open the same browser profile to access saved reports. Server-side API routes authorize the workspace before reading or writing its data.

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

Future work includes monitoring and watchlists, scheduled rescans and alerts, GitHub Actions, private repositories and managed API keys, broader data flow, MCP integrations, team workflows, and controlled runtime observation.
