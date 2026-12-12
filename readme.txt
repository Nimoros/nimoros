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
- /app shows open findings, saved inspections, active projects, and inspection
  activity over 24 hours, 7 days, 30 days, or 90 days.
- /app/activity records workspace actions. In /app/settings you can change
  the theme, motion preference, table density, page size, and export format.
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
