NIMOROS | Implemented features
=============================

NIMOROS helps you review an AI skill before installing or updating it. It
reads the source without executing the skill, shows where code uses a
credential, and compares that access across versions.

Inspect a skill
---------------
- Open /analyze to inspect a public GitHub repository or upload a source ZIP
  up to 16 MiB. The page shows findings and coverage and saves the report in
  your workspace.
- Use /app/inspect to select a GitHub branch, tag, or commit, an optional
  skill directory, and a project policy version. Each report records the
  resolved commit. You can follow progress, cancel a job, or retry it.
- Import a version 1 JSON report (up to 2 MiB) to preview it in the current
  tab. Choose "Save to workspace" to keep it.

What the analyzer checks
------------------------
- Reports compare declarations with detected access. Markdown instruction
  findings include the matched rule and the local reference chain. The
  coverage view identifies references the analyzer could not inspect.
- JavaScript and TypeScript syntax checks recognize network requests,
  environment reads, file access, process launches, and selected messaging
  and wallet operations. For supported requests, the analyzer traces a
  credential reference to its destination and placement, such as a header.
- Python, Go, Rust, Java, shell, and other languages use pattern checks.
  The analyzer also reads tagged code blocks in SKILL.md, capability
  declarations in SKILL.md or flowmead.json, and dependencies in package.json.
- Findings link to redacted source evidence by file and line. Coverage lists
  analyzed and skipped files, parse failures, and unresolved destinations.
  A destination computed at runtime can remain unknown after a completed scan.

Review reports and changes
--------------------------
- In /app/reports, search and filter by project, source, severity, policy
  result, coverage, review status, or date. Open a report's access map to
  follow a credential to a request and inspect the evidence behind it.
- Accept, defer, or request changes on a report or finding and record the
  reason. Individual findings also support suppression with an optional
  expiry. Export a report with its evidence and decisions as JSON or Markdown.
- In /app/projects, organize inspection history and edit versioned policies.
  Rules can allow, flag for review, or deny an operation. Credential rules
  can specify the allowed origin, HTTP method, placement, and header name.
- Compare two snapshots to see changes in access, declarations, dependencies,
  and coverage. Set a reviewed report as the baseline for a source and
  directory to surface later access changes in the overview's review queue.

Workspace and examples
----------------------
- /app/installed previews and saves local CLI inventories. Search by skill,
  filter by scope or integrity, group identical copies, and inspect file-level
  changes. A paired device can explicitly sync its sanitized observations.
  Use the local scan, approve, verify, and restore commands for installed
  files. See README.md for the digest format and recovery steps.
- /app shows open findings, saved inspections, active projects, and inspection
  activity over 24 hours, 7 days, 30 days, or 90 days. The dashboard shares
  the landing page's palette and typography. Headings, forms, and report
  panels align to the same margins on desktop and mobile.
- /app/activity records workspace actions. In /app/settings you can change
  the theme, motion preference, table density, page size, and export format.
- /app/monitoring watches reviewed GitHub snapshots. /app/alerts links
  changes to the evidence and supports acknowledgment, snoozing, and
  resolution. The scheduler runs with npm run monitor:once. Configure
  optional delivery channels on /app/integrations.
- /app/access-map traces credential, skill, project, and destination
  relationships across snapshots and installed device observations.
- /app/analyst explains a saved report or comparison with file-and-line
  citations. Local explanations work offline on the server. Model-assisted
  evidence ordering requires server configuration and explicit consent.
- GitHub App settings are on /app/integrations. Pull request checks use the
  base revision's policy and attach results to the inspected head commit.
  The reusable GitHub Actions workflow also produces a SARIF artifact.
- /explore searches public GitHub skill collections. Compare descriptions,
  authors, skills.sh installs, repository forks and workspace ratings.
  Choose Inspect to scan a pinned skill directly from its public archive.
  Use npm run explore:refresh to update the saved index for GitHub outages.
  Existing PostgreSQL installations can add ratings with
  npm run db:migrate -- --ratings-only and verify with npm run db:check.
- /explore also lists explicitly published GitHub snapshots. Open a saved
  repository report, preview its public fields, and confirm publication.
  Each public detail links to the exact commit, with a timeline, evidence
  and embeddable badge. Withdrawing a snapshot also disables the badge.
- The opt-in local runtime executes supported WebAssembly modules after a
  matching local approval and enforcement checks. The CLI handles permission
  prompts, revocation, stop and audit. /app/runtime opens a redacted local
  audit export in the current tab. For setup see docs/runtime.md.
- The homepage links to a worked Market Reader comparison. Open it to see
  where v1.1 sends an API key to a new destination denied by the sample
  policy. Other built-in samples cover a runtime destination and a wallet
  transaction. The inspection and review guide is at /docs.

Run locally
-----------
Use Node.js 22.13 or later. Run these commands from the project directory.

  npm install
  npm run dev

Open http://localhost:3000/analyze to inspect a skill or /app to see the
workspace. A browser cookie identifies your saved workspace. With database
settings empty, the server stores data in .flowmead/workspace.sqlite.
For PostgreSQL (including Supabase), set DATABASE_URL and run
npm run db:migrate to prepare the schema. See .env.example for the settings.

The bundled flowmead CLI can inspect local files, compare JSON reports, and
check a skill against a policy. Try the update shown on the homepage with
this command.

  npm run flowmead -- check samples/market-reader/v1.1 --policy samples/market-reader/policy.json

The command prints a report and exits with code 2 for the policy violation.
