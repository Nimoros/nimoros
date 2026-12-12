# Inspecting installed skills

Run the CLI from the NIMOROS checkout with Node.js 22.13 or later. These examples use the bundled Market Reader source. A scan reads files locally. The web app only sees an inventory after you import it or explicitly sync a paired device.

```sh
npm run nimoros -- roots
npm run nimoros -- scan --path samples/market-reader/v1 --out inventory.json
npm run nimoros -- approve --path samples/market-reader/v1
```

Read the report and its coverage. To record a decision, supply the full SHA-256 printed by the preview in place of DIGEST.

```sh
npm run nimoros -- approve --path samples/market-reader/v1 --digest DIGEST --confirm
npm run nimoros -- verify --path samples/market-reader/v1 --json
npm run nimoros -- verify --path samples/market-reader/v1 --watch
```

For clean JSON on stdout use `npm run --silent nimoros -- scan --path samples/market-reader/v1 --json`. Use `--policy policy.json` to evaluate an explicit local policy. Review uses that version of the policy. Scan and verify both report the latest observation time. Upstream currency remains unknown during an offline scan. A partial static analysis can accompany a matching complete file manifest.

## Discovery

With no path argument the scanner looks under the current project's documented skill layouts. Use `--global` to include known personal roots. Repeat `--path` to override discovery with one or more dedicated folders. Pass a repository's skill root directly when starting from another directory. A discovered skill must contain a regular `SKILL.md`. Independent copies keep independent, device-specific IDs even when names and bytes match. An alias to an authorized skill can add an agent association. Limits, broken links and other omissions appear as issues. Plugin caches, machine-admin directories and vendor-specific custom configuration can be inspected through an explicit path.

| Agent | Project directory | Additional personal directory with --global |
| --- | --- | --- |
| Claude Code | .claude/skills | ~/.claude/skills |
| Codex and shared Agent Skills | .agents/skills | ~/.agents/skills |
| Cursor | .cursor/skills, .agents/skills | ~/.cursor/skills, ~/.agents/skills |
| GitHub Copilot | .github/skills, .claude/skills, .agents/skills | ~/.copilot/skills, ~/.agents/skills |
| OpenClaw | skills, .agents/skills | ~/.openclaw/skills, ~/.agents/skills |

The paths above follow the agents' published conventions. [Claude Code](https://code.claude.com/docs/en/skills), [Codex](https://developers.openai.com/codex/skills/), [Cursor](https://cursor.com/docs/context/skills), [GitHub Copilot](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills), [OpenClaw](https://docs.openclaw.ai/skills).

## Manifest and local trust

Manifest v1 hashes each regular file's original bytes with SHA-256. Paths use slash separators and Unicode NFC. Sort by UTF-8 path bytes. Start a second SHA-256 with the UTF-8 bytes of `nimoros-manifest-v1` and a NUL byte. For each sorted file, append the path length as an unsigned four-byte big-endian integer, the path bytes, and the raw 32-byte file digest. Empty directory names, timestamps, permissions and a top-level .git directory are outside this comparison. Text line endings and binary file bytes participate. Unsupported language files also participate.

The local implementation targets POSIX filesystems. It rejects links, hard-linked files, special files, private-key and environment filenames, case-folded or normalized path collisions, and unreadable or unstable files. It caps a single skill at 4,096 entries, 1,024 regular files, depth 32, 4 MiB per file, 16 MiB total and ten seconds of inventory collection. A missing or incomplete manifest gives Unverified. The analyzer has additional coverage limits.

Approving a snapshot stores its manifest, exact bytes for recovery, file modes, source and directory when known, report ID, policy version, analyzer version, and timestamp in the user-owned SQLite database under `~/.nimoros`. Keep this directory private. `NIMOROS_STATE_DIR` selects a different owner-only directory outside the inspected roots. Back up this directory to retain approvals and local device identity. Loss of the database requires a new review. Local Git origin and checkout revision are recorded when readable and available. In a project with an installation lock, the displayed source comes from the matching lock entry. Unknown source metadata stays unknown.

A project `skills-lock.json` is read separately. Version 1 uses the historical path-plus-content hash with locale sorting. Version 2 uses UTF-8 path order, CRLF normalization for text, and length-framed file contents. Unsafe/incomplete input gives Unverified, and unknown formats give Unsupported. Lock results describe consistency with the lock and cannot grant a NIMOROS approval. [Upstream lock implementation](https://github.com/vercel-labs/skills/blob/main/src/local-lock.ts), [documented v2 hash](https://github.com/vercel-labs/skills#lock-file-content-hash).

## Restore and recovery

Run `npm run nimoros -- restore --path PATH` for the proposed file changes. Add `--confirm` to stage approved bytes, check their digest, move the existing directory to a sibling backup, install the staged directory, and verify the final digest. The output includes the backup's name. Restore refuses a target with excluded entries or a .git directory. Replacement uses same-parent renames. A crash between them can temporarily leave the original path absent. Run `restore --path PATH --recover --confirm` after an interruption to recover a missing target from the journaled backup and verify the recovered content. Review the backup before removing it.

| CLI status | Meaning |
| --- | --- |
| 0 | Scan complete within supported checks, successful approval/restore, or verification matches |
| 1 | Command, storage, confirmation or input error |
| 2 | Existing policy check found a violation |
| 3 | Partial check, scope limitation, or existing policy check requires review |
| 4 | Verify detected modified or missing approved content |
| 5 | Verify found installed content without local approval |

## Workspace inventory and device approval

For an active paired device linked to an approved workspace repository report, the installed skill detail shows each watch's last check against the reviewed commit. **Current** and **Update available** compare that commit with the monitored ref. A changed local file is tracked independently under **Installed integrity**. Manual imports, unlinked observations and reports without a successful watch show **Unknown** for the upstream version.

Import `inventory.json` in Installed Skills to preview the sanitized fields and save the observation. For pairing, generate a single-use code in that page, run `npm run nimoros -- pair --url ORIGIN --code CODE`, and run `sync --file inventory.json` to preview the payload. Add `--confirm` to send it. Use `disconnect` to revoke the paired device. Inventory includes relative evidence locations, operation names and file digests or changes. Raw source, local filesystem roots, reviewer secrets and recoverable file bytes stay on the device.

To rely on a reviewed web snapshot, add `--from-report REPORT_ID` to a confirmed approval. The paired workspace must verify the review and manifest attestation for that report. The CLI also verifies the exact current digest and locally known source, directory and revision. Imported reports and editable installation locks cannot authorize this operation.
