# Public skill explorer

The skill directory on `/explore` lists every `skills/<name>/SKILL.md` in the indexed revision of Anthropic's public skills collection. Select a name to read the source. **Inspect** opens the workspace form with the repository, exact commit, and skill directory filled in. Directory membership describes the source available for inspection. Published findings appear in the **Published snapshots** section after the owner confirms a public preview.

The server resolves the [source collection](https://github.com/anthropics/skills/tree/main/skills) on GitHub and reads the complete tree at that commit. Each card shows the number of regular files in the skill directory, including nested resources, and their total size when available. These figures describe repository contents. Actual inspection coverage appears in the report.

The public directory is eligible for revalidation on the next visit after ten minutes. If the refresh fails, Explore marks the saved GitHub revision and retries on visits after three minutes. Search and inspection links still use that saved commit. To update the bundled copy, run `npm run explore:refresh` or pin it with `npm run explore:refresh -- <40-character-commit>`. Review the index change and rebuild the app.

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

For an existing PostgreSQL workspace missing the Explorer tables, run `npm run db:migrate -- --explorer-only`, then `npm run db:check`. This migration prepares the four Explorer tables and three indexes in one transaction. A healthy catalog with no publications returns an empty snapshot list from `/api/explore`.
