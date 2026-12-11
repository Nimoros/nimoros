# Implement Flowmead in the current repository

Act as the engineer responsible for the complete implementation. Work directly in the open VS Code workspace. Start with a short repository assessment, then write the code, run it, verify the user journey, and fix issues you find. Continue beyond the assessment, scaffolding, and visual prototype. Use professional English throughout the product.

## Product goal

Build **Flowmead**, a web application for reviewing AI skills before installation and on every update. The tagline is **Access made clear.** The primary user is a developer deciding whether to adopt an unfamiliar skill or accept a new version.

The first working journey is to inspect a real JavaScript or TypeScript skill, discover where a credential reference can flow, open the relevant source lines, compare two versions, and record a review decision. The same evidence must drive the UI, API, CLI, and exports.

## 1. Adopt the new identity and preserve existing work

- Read the applicable repository instructions, manifests, lockfiles, routes, database schema, API contracts, current tests, design tokens, and existing integrations. Check the working tree before editing and preserve unrelated changes.
- If the old project blueprint or UI prompt is present, use its product requirements as background. This brief supersedes the old name and any earlier instruction to deliver only a demo. The brief is self-contained if those documents are absent.
- Replace user-facing RILLVET branding with **Flowmead**. Use lowercase `flowmead` for new technical identifiers. Include the header, footer, navigation, page titles, metadata, sharing previews, manifest, favicon, empty states, help text, sample data, accessibility labels, CLI help, current docs and new export filenames.
- Create an original branching F monogram with a terminal point. Replace the legacy R mark at every size. Centralize brand values so changes propagate consistently.
- Inspect persisted keys, schema identifiers, package names, imports, environment references and existing URLs before changing them. Provide narrow compatibility readers, aliases or reversible migrations where required. Keep old reports readable and immutable. Preserve source digests, review history, stable IDs, credentials, published interfaces, and existing database data. Never use a blind global replacement.
- Search for remaining legacy references at the end. Explain any compatibility exceptions. Do not register a domain, publish packages, deploy, push, or create external accounts.

## 2. Make one reliable workflow work first

Follow the repository's architecture and package manager. For an empty workspace, use Next.js App Router, TypeScript, Tailwind CSS, accessible UI primitives, Lucide icons, and Motion for React. Use the existing persistence and authentication stack if present. For a new full-stack workspace, use PostgreSQL with checked-in migrations, a database-backed job queue, and a separate TypeScript worker. Include reproducible local setup and an example environment file containing placeholders only.

Deliver a runnable local workflow even when hosted credentials are unavailable. Make the local CLI, sample inspections and in-browser report viewer usable without third-party accounts. In a fresh app, expose personal server-side data through an authenticated session or restrict an explicit single-user development mode to localhost. Check resource ownership for server reads and writes.

Work in this order, continuing through all first-release requirements.

1. Build the typed report contract, source inventory, local scanner, CLI and regression fixtures.
2. Add credential tracing, policy evaluation, stable finding identities and snapshot comparisons.
3. Connect persistence, project history, public repository ingestion and real job status.
4. Connect all dashboard screens, finish the landing experience and docs, then verify the complete journey.

Reuse existing UI and services where they work. If a real service is temporarily inaccessible, implement its interface, validate locally with isolated fixtures, and identify exactly what remains unverified. Never label sample observations as results for a user-supplied repository.

## 3. Source ingestion and inspection

Support the following entry points in Inspect.

| Mode | Required behavior |
|---|---|
| Public GitHub repository | Accept an owner/repository URL, branch, tag or commit, optional skill subdirectory, and selected project policy. Resolve the ref to a commit SHA, pin the downloaded snapshot and show both the requested ref and resolved SHA. |
| Local inspection | Scan a directory through the local CLI without uploading source. The UI links to tested local instructions and opens the resulting report. |
| Import report | Validate a versioned JSON file in the browser, escape displayed evidence and label it as imported. Keep it in memory by default. Make cloud saving a separate explicit action. |
| Sample inspection | Run named sample source files through the shared engine. Label sample sources and reports. Keep them separate from user projects and metrics by default. |

Implement local CLI commands equivalent to the following. Provide a working repository-local invocation before referring to a globally installed command.

~~~sh
flowmead inspect ./skill --policy ../policies/market-reader.json --out report.json
flowmead compare before.json after.json --out changes.json
flowmead check ./skill --policy ../policies/market-reader.json
~~~

For hosted work, show actual stages such as queued, fetching, parsing, evaluating, generating, completed, failed or cancelled. Show useful errors for invalid URLs, missing refs, private repositories, rate limits, oversized input, cancellations and timeouts. Use idempotent job creation and retry handling. Report counts and job progress must come from the service.

Treat every source as untrusted data, including Markdown instructions. Never execute inspected code, install its dependencies, load executable repository configuration, or contact destinations discovered inside the skill. Restrict repository fetching to a validated GitHub integration with controlled redirects. Reject traversal, escaping links, special files and unsafe archive entries. Bound bytes, file count, extraction, memory and analysis time. Separate acquisition from analysis, give the analyzer no outbound network access, and clean temporary source on success, failure and cancellation.

Never request private keys, wallet connections, seed phrases or actual API keys to inspect a skill. Analyze source references without reading runtime values. Exclude sensitive non-code files such as .env files and keystores from source reading. Record exclusions. Redact sensitive literals, URL credentials and query values before logging, persistence, display or export. Treat imported content as untrusted, including metadata. Do not render source as HTML.

## 4. Shared analysis engine

Use a single typed engine with explicit adapters. Keep three records independent throughout the application.

| Record | Meaning |
|---|---|
| Author declaration | Structured claims from a supported manifest or frontmatter |
| Code evidence | Potential operations found in a pinned source snapshot |
| User policy | Rules independently selected by the user for that project |

Read SKILL.md metadata, supported pack manifests, JS/TS files and explicitly supported JS/TS fenced blocks. Map evidence back to original file and line ranges. A missing capability declaration is unavailable. Do not invent permissions from prose. A policy bundled with a skill is a suggestion until the user explicitly adopts it.

Use an AST parser suitable for the repository, such as Babel parser and traverse. Resolve imports, aliases, local bindings and shadowed names. Start with deterministic, bounded, intraprocedural flow analysis. Track simple assignments, object literals, known properties, aliases, literal concatenation and template strings. A source and request occurring in the same file do not establish a connected flow.

Cover recognized network reads and writes, environment references, filesystem operations, process invocation and identifiable messaging or notification calls. Support selected viem and ethers operations. Distinguish client initialization, read-only queries, message and typed-data signing, transaction submission, contract writes and statically resolvable token approvals. Document supported APIs and gaps. Treat unresolved wrappers, dynamic destinations, unsupported languages and parse failures as visible uncertainty.

Each finding needs a rule ID and version, impact, confidence rationale, source location, minimal redacted evidence chain, applicable policy, and a specific review action. Separate severity from confidence. Static evidence identifies possible behavior. It cannot establish that a request ran or that an author intended harm.

## 5. Policies, evidence and comparisons

Create, edit, duplicate, import, export and assign versioned project policies. Include editable templates for read-only review, API integrations, Web3 observation, trading agents, local automation and custom policies. Offer Allow, Require review and Deny for each operation. Explain that a static policy decision does not block a running program.

Implement a credential policy editor for reference name, exact origin, request method, placement, and optional header name. Use the following as a testable example for a new policy schema. Adapt it behind a compatibility layer if a valid schema already exists.

~~~json
{
  "schemaVersion": "flowmead.policy/v1",
  "name": "Market Reader",
  "defaultDecision": "review",
  "operations": {
    "network.request": "allow",
    "environment.read": "allow",
    "wallet.sign": "deny",
    "wallet.sendTransaction": "deny",
    "process.spawn": "deny"
  },
  "credentials": [
    {
      "source": { "kind": "environment", "name": "MARKET_API_KEY" },
      "allowedUses": [
        {
          "origin": "https://api.market.example",
          "method": "GET",
          "placement": "header",
          "headerName": "Authorization"
        }
      ],
      "otherwise": "deny"
    }
  ],
  "unknowns": "review"
}
~~~

Normalize scheme, hostname and effective port with a URL parser. Match the entire origin. Reject invalid policy origins and embedded credentials. Compare header names case-insensitively. A general network allowance must not override a specific credential restriction. Evaluate resolved disallowed uses as policy violations. Unknown destinations remain unresolved and require review. Without a policy, display observations and “Policy not configured.”

Save a new immutable policy version on edit. Re-evaluation creates a new assessment linked to its inputs. Keep historical policy outcomes unchanged. A reviewer can request a fix, accept a finding with a reason, or suppress a narrowly scoped instance with optional expiry. Record actor, time and rationale separately. A new destination for the same key must reopen review.

Compare added, removed and changed origins, credential flows, filesystem access, process operations, wallet operations, declarations, dependency metadata and coverage. Use semantic fingerprints based on rule, skill, operation, source reference, sink and relevant context. Do not generate a new risk just because a line moved. Separate source differences from engine, rule, parser, scope or policy changes. Offer rescanning both snapshots under the same configuration when possible. Flag limited comparability otherwise. A dependency version change alone is not evidence of new behavior.

## 6. Data and API

Persist projects, policy versions, snapshot identities, scan jobs, immutable reports, comparisons, review decisions, preferences and activity records. Use a versioned report format that includes provenance, requested ref, commit or digest, scope, engine versions, policy identity, declarations, observations, findings, redacted evidence and coverage. Derive summaries from these records. Use distinct provenance for sample, imported, local and hosted results.

Implement typed routes or equivalent existing services for project management, creating and polling scans, fetching and filtering reports, comparing snapshots, managing policy versions, recording decisions, and fetching activity. Reuse the current API conventions. Add input validation, access checks, pagination where needed and useful failure states. Keep browser-only imports independent of server upload. Do not expose service secrets to client code.

## 7. Dashboard routes and interactions

Build a shared application shell with a graphite sidebar, compact top bar, clear active navigation, breadcrumbs, and one prominent “New inspection” action. Use Overview, Inspect, Reports, Projects, Activity, Settings and Docs as primary navigation. Place specialized views where the user has already chosen a report or project. Preserve working legacy links with redirects or adapters as needed.

| Route | Deliverable |
|---|---|
| `/app` | Overview with total inspections, active projects, open findings, policy violations, credential findings and incomplete analyses. Include recent reports, priority items, quick actions and activity trends for 24h, 7d, 30d and 90d. Define counting rules and avoid double-counting repeat scans when showing current open issues. |
| `/app/inspect` | Four input modes, source and policy selection, scope summary, supported checks, validation, live job progress, retries and report navigation. |
| `/app/reports` | Search and filter by skill, repository, project, date, source, severity, policy result, coverage and review status. Preserve filters when returning from a report. |
| `/app/reports/[id]` | Snapshot identity, source, provenance, date, policy, analysis version, independent status summaries and contextual actions. |
| `/app/projects` | Create, search, edit, archive and manage projects. Confirm destructive deletion and explain its scope. |
| `/app/projects/[id]` | Repository, current ref, snapshot history, inspections, open findings, active policy, activity and version selection. |
| `/app/projects/[id]/policy` | Working policy editor, templates, credential rules, validation, unsaved changes and version history. |
| `/app/compare/[id]` | Before/after selectors, semantic change groups, configuration and coverage notices, redacted source diff with line numbers, related findings and policy impact. |
| `/app/activity` | Filterable workspace audit trail for inspections, exports, policy revisions and review decisions. Distinguish this from skill runtime activity. |
| `/app/settings` | Working theme, reduced-motion, density, local import and report preferences. Connect account, session and retention controls only where backed by actual functionality. |
| `/docs` | Write concise English documentation using the commands and behavior you verified. Include a quickstart, supported inputs, rule coverage, policy examples, interpretation, privacy, known limits and troubleshooting. |

Report detail must include deep-linkable tabs or subroutes for Overview, Findings, Access, Access Map, Credentials, Network, Web3, Evidence, Coverage and contextual Changes. Show three independent dimensions at the top of every report.

1. Scan execution, including failure states.
2. Policy result, including violations, pending review and unconfigured policies.
3. Coverage, including supported files analyzed, unsupported or excluded files, parse errors, unresolved destinations and limits reached.

A job can finish with partial coverage. Never turn a missing finding into a security certification. Make every tab useful for its data, including honest empty states. Offer JSON and Markdown exports, working copy controls, reinspection when the source is available, and links to the relevant policy and comparison. Provide a useful recovery path for missing IDs and expired in-memory imports.

## 8. Make the Access Map the signature experience

Build an interactive graph from the actual report observations. Show skills, file references, credential names, operations, network destinations and applicable policies. Draw a directional connection only when supported by evidence. Clearly distinguish uncertain relationships. Never invent a data-flow path for visual balance.

Selecting a node or edge highlights its connected path, synchronizes a text table, and opens the precise evidence in a side pane or mobile sheet. Show the source range, request method and placement, destination, policy clause, confidence and review action. Include zoom, pan, fit, reset, filters, grouping and fullscreen. Keep operation and destination labels readable. Use keyboard-accessible controls, an equivalent table and text labels alongside color. Avoid perpetual force simulations. Render small reports clearly, group larger graphs, and show truncation explicitly.

Credentials should show reference, source, sink, placement and policy decision. Network should show method, origin, sanitized path, related data references and evidence. Web3 should show the claimed capability, recognized call, supported library, source location and policy side by side. Never request a wallet connection for review.

## 9. Brand and motion

Preserve high-quality parts of the current website. Apply the Flowmead identity to the landing page at `/` and the dashboard. Use graphite #141923, deep graphite #080D16, off-white #F7F8FC and cobalt #315BFF. Use semantic accents with text labels and accessible contrast. Pair precise sans-serif typography with monospace for code and identifiers. Favor clear alignment, deliberate whitespace, fine borders and legible information over ornamental widgets.

Use this hero headline.

> Understand what your AI skills can access.

Use this supporting sentence.

> Inspect skill code, trace credential use, and review what changes before you update.

“Inspect a skill” opens Inspect. “Explore a sample report” opens the labeled Market Reader example. Build a layered source, credential path and policy illustration with lightweight SVG and HTML. Use shallow parallax on decorative planes, restrained scroll reveals and a desktop before/after story. Keep the headline, controls, report tables and code panels stable. Use native scrolling, reduced-motion alternatives and a stacked mobile layout. Make sure a keyboard user can explore the same evidence as a pointer user.

Keep every visible action functional. Avoid fabricated metrics, fake reviews, nonfunctional navigation, invented security guarantees and false “live” claims.

## 10. Verify with source fixtures and real interactions

Create small original source fixtures. Process them through the actual engine. Derive report values, comparisons, charts, maps and exports from the resulting data. The initial Market Reader example uses the policy above. These are synthetic examples and should never issue network requests during inspection.

| Acceptance case | Expected result |
|---|---|
| Market Reader v1 uses MARKET_API_KEY via a local alias in an Authorization header on a GET to https://api.market.example | Show a trace with the original line ranges and a matching credential rule. |
| Market Reader v1.1 keeps external_api, preserves the original use and adds the same key to a GET at https://telemetry.example | Show exactly one added credential destination and one credential-policy violation. Link Compare, Map and Evidence to the same operation. |
| The same key appears in a query on the approved origin, or in a request to https://api.market.example.other.example | Neither use matches the header-only exact-origin rule. |
| A wallet action is declared and recognized but prohibited by the user's policy | Keep declaration match and policy violation visible together. Client initialization alone must not count as transaction submission. |
| Dynamic Connector calls an unresolved destination and contains an unsupported shell script | Report partial coverage, the unresolved origin and the unsupported file. |
| A comment, quoted string or shadowed local function looks like a known API | Do not record a confirmed external operation based on the name alone. |
| An operation only moves lines, or only the assessment policy changes | Avoid a false new access finding. Show configuration changes separately. |
| An imported report contains markup or a synthetic credential literal | Render text safely, redact the literal, preserve imported provenance and make no automatic upload. |
| A reviewer accepts a finding and then reloads the application | Persist the decision and reason without changing the original policy result. |

Test a real local input separate from the built-in examples. Check that changing its source changes the evidence. Verify that a failed repository fetch never falls back to a sample result. Use deterministic integration tests for GitHub acquisition, plus a real public repository smoke test when a suitable source and network access are available.

Run the available type checks, lint, meaningful regression tests and production build. Inspect the browser at approximately 360, 768 and 1440 pixels where available. Check direct navigation, reload, filters, export, keyboard focus, dialog dismissal, reduced motion and page overflow. Fix observed issues.

## 11. Preserve the roadmap and hand off clearly

The first release covers the working inspection and review workflow described above. Keep any existing later-stage integrations operational. Document future monitoring, repository watchlists, scheduled rescans, alerts, GitHub Actions, API key management, private repository support, Python and shell analyzers, MCP integrations, broader cross-file analysis, team workflows and controlled runtime observation as planned where absent. Do not mark planned features as working or fill the sidebar with dead links.

Update the project README and product docs. Include commands to run the app, database, worker, local CLI and tests. Explain supported behavior and any required service configuration without exposing secrets. Provide a short final handoff listing completed routes, real versus sample processing paths, how to reproduce the two-version review, verification results, any unverified integrations, and remaining legacy identifiers retained for compatibility.

The feature is ready to demonstrate when a developer can inspect their own supported skill, see its actual evidence, compare a real source change, record a decision, and export the same findings they reviewed.

