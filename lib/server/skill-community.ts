import { reportReasons, type ReportReason, type SkillPreferences, type SkillUpdate } from "../skill-community";
import { WorkspaceError, isRecord } from "./http";
import { canonicalSkillKey } from "./skill-ratings";
import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";

function validReason(value: unknown): value is ReportReason {
  return typeof value === "string" && Object.hasOwn(reportReasons, value);
}

export function parseSkillUpdate(data: unknown): SkillUpdate {
  if (isRecord(data)) {
    const { action, value } = data;
    if (action === "bookmark" && typeof value === "boolean") return { action, value };
    if (action === "report" && (value === null || validReason(value))) return { action, value };
  }
  throw new WorkspaceError("Choose a bookmark action or a report reason.", 400);
}

export class SkillCommunityStore {
  constructor(private readonly db: WorkspaceDatabase = getWorkspaceDatabase()) {}

  async list(workspace: string): Promise<SkillPreferences> {
    const rows = await this.db.query(`
      SELECT skill, NULL AS reason FROM nimoros.skill_bookmarks WHERE workspace = ?
      UNION ALL
      SELECT skill, reason FROM nimoros.community_reports WHERE workspace = ?`, [workspace, workspace]);
    const preferences: SkillPreferences = {};
    for (const row of rows) {
      const key = canonicalSkillKey(String(row.skill));
      const entry = preferences[key] ??= { bookmarked: false, reason: null };
      if (row.reason === null) entry.bookmarked = true;
      else if (validReason(row.reason)) entry.reason = row.reason;
    }
    return preferences;
  }

  async update(workspace: string, key: string, change: SkillUpdate) {
    const skill = canonicalSkillKey(key);
    const { action, value } = parseSkillUpdate(change);
    return this.db.transaction(workspace, true, async tx => {
      const now = new Date().toISOString();
      if (action === "bookmark") {
        if (value) await tx.query(`INSERT INTO nimoros.skill_bookmarks(workspace, skill, created_at) VALUES(?, ?, ?)
          ON CONFLICT(workspace, skill) DO NOTHING`, [workspace, skill, now]);
        else await tx.query("DELETE FROM nimoros.skill_bookmarks WHERE workspace = ? AND skill = ?", [workspace, skill]);
      } else if (value === null) {
        await tx.query("DELETE FROM nimoros.community_reports WHERE workspace = ? AND skill = ?", [workspace, skill]);
      } else {
        await tx.query(`INSERT INTO nimoros.community_reports(workspace, skill, reason, created_at) VALUES(?, ?, ?, ?)
          ON CONFLICT(workspace, skill) DO UPDATE SET reason = excluded.reason, created_at = excluded.created_at`,
          [workspace, skill, value, now]);
      }
      return new SkillCommunityStore(tx).list(workspace);
    });
  }
}
