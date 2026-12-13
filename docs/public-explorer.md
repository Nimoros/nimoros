# Public skill explorer

The **Global skills** directory on `/explore` indexes selected public collections. It includes Anthropic, OpenAI's curated skills, Vercel Labs, Google Gemini, Cloudflare, Supabase, and Expo's stable plugin. [The source list](../lib/server/skill-directory.ts) fixes the repositories and skill roots. User search terms stay within the application.

Select a skill name to read its pinned `SKILL.md`. **Details** shows the description from that file and identifies the author when declared. Otherwise, the card labels the GitHub owner as publisher. File counts and sizes cover regular files in the skill directory, including nested resources. The inspection report describes actual analysis coverage.

Install counts use the [skills.sh directory](https://skills.sh/) and require an exact match on both the repository and skill ID. They measure reported installs. The number of active users is unknown. Fork counts belong to the entire GitHub repository. Counts link to their original sources and missing metrics are shown as unavailable.

## Ratings

**Rate** opens a one-to-five-star picker. A first vote establishes a workspace cookie if necessary. A workspace can change or remove its vote. Votes apply across versions of the same repository and skill path. Two skills with the same name in different repositories have independent scores. A workspace is a browser identity, so the count does not establish unique people.

`GET /api/explore/ratings` returns averages, counts and the current workspace's vote. An unrated entry has no average. `PUT /api/explore/ratings` accepts a directory key and an integer rating, or `null` for removal. Both responses are private and uncached. Votes never publish inspections.

## GitHub requests and refreshes

**Inspect** opens the workspace with the repository, commit and folder already filled in. For verified directory pins the inspector downloads the public commit archive without a token, verifies its root, then applies the regular archive and scope checks. Other inspections resolve the repository and revision through GitHub's API. If the API is unavailable, use a ZIP or wait until the displayed reset time. An optional server-side `GITHUB_TOKEN` raises the quota for ordinary workspace inspections. Directory updates and publication checks remain anonymous.

The public directory is eligible for revalidation on visits after an hour, or after 30 minutes when using saved revisions. Each collection has a saved GitHub revision and the directory reuses metadata for unchanged files. Install counts can refresh independently. The server pauses API requests on rate-limit responses and reserves remaining anonymous requests for inspections when the budget is low.

Run `npm run explore:refresh` to rebuild the bundled index, or pass one collection with `npm run explore:refresh -- supabase/agent-skills`. Optionally append a full 40-character SHA to pin the saved revision. A lone SHA still selects the Anthropic collection. Review the changes and rebuild the app.

The publication database is queried separately for each request. The directory remains available if the database fails. A failed search shows a retry control, while a successful search with zero publications shows an empty list.

## Publishing an inspection

Open an existing GitHub inspection in its workspace, select the public sharing option and review the sanitized preview. To publish, explicitly confirm that preview within ten minutes. The workspace can withdraw its snapshot from the same report. The public detail, comparison, search and badge endpoints read current publication records and send uncached responses.

Generating the preview makes fresh, unauthenticated GitHub requests for repository visibility, repository identity and the exact commit. The server downloads the pinned source as text, runs the shared static analyzer and applies the independent public ruleset. Confirming publication checks that the repository and commit remain publicly accessible. Local inventories, sample reports, uploads and JSON imports are ineligible. An upstream tag moving later leaves the published commit unchanged.

The preview shows the specific public fields and limitations. Workspace identifiers, local paths and inventory, private policies, review notes, credential names and source excerpts stay out of the projection. Credential categories and a conservative allowlist of external service domains support filtering. The public view identifies its scan time, analyzer, ruleset and coverage. It represents the observations at that commit. Repository visibility is checked at publication time. A later upstream visibility change does not revoke an already shared copy.

## Data access and recovery

- `/explore` lists active publications. Search the repository, directory or commit and filter by permission, credential category, service domain, severity, scan date and coverage.
- `/api/explore?id=PUBLIC_ID` returns one published projection and up to 100 related versions from the same repository and directory.
- `/api/explore?before=PUBLIC_ID&after=OTHER_ID` returns two comparable public snapshots. `/api/explore/PUBLIC_ID/badge` serves the SVG linked from the public detail view.
- `/api/publications` requires a workspace cookie. Preview and confirmation tokens are single-use, scoped to that workspace and invalidated by a replacement preview. Withdrawing a snapshot deletes its public row, search facets and ownership link in one transaction. Copies independently saved by recipients are outside the application's control.

No publication-specific environment variables are required. Apply `npm run db:migrate` before deploying against PostgreSQL. SQLite applies its additive schema when opened. When importing an existing workspace, the migration copies its active public snapshots, ownership and search facets together. Expiring preview tokens are regenerated on the destination. Restoring from backups should account for withdrawals made after the backup date before serving public traffic.

For an existing PostgreSQL workspace missing publication tables, run `npm run db:migrate -- --explorer-only`. Use `npm run db:migrate -- --ratings-only` to add the ratings table and index. Verify the schema with `npm run db:check`. A healthy catalog with no publications returns an empty snapshot list from `/api/explore`.
