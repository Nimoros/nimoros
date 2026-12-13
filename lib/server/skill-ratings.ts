import { safeSourcePath } from "../analysis/source";
import { WorkspaceError } from "./http";
import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";

export type SkillRating = { average: number | null; count: number; mine: number | null };

// GitHub names are case-insensitive. Git tree paths are case-sensitive.
// The directory identifies the skill across commits.
export function canonicalSkillKey(key: string) {
  if (typeof key !== "string" || !safeSourcePath(key) ||
      !/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9._-]{1,100}(?:\/.+)?$/i.test(key)) {
    throw new WorkspaceError("Choose a skill from the directory.", 400);
  }
  const [owner, repository, ...path] = key.split("/");
  return [owner.toLowerCase(), repository.toLowerCase(), ...path].join("/");
}

export class SkillRatingStore {
  constructor(private readonly db: WorkspaceDatabase) {}

  async list(keys: readonly string[], workspace?: string): Promise<Record<string, SkillRating>> {
    const requested = keys.map(key => [key, canonicalSkillKey(key)] as const);
    const unique = [...new Set(requested.map(([, skill]) => skill))];
    const ratings = new Map<string, SkillRating>();
    // Keep parameter counts bounded even for large collections. No voter IDs
    // leave the database, including when the viewer has no workspace cookie.
    for (let start = 0; start < unique.length; start += 500) {
      const batch = unique.slice(start, start + 500);
      const rows = await this.db.query(`
        SELECT skill, COUNT(*) AS votes, AVG(rating) AS average,
               MAX(CASE WHEN workspace = ? THEN rating END) AS mine
        FROM nimoros.skill_ratings
        WHERE skill IN (${batch.map(() => "?").join(",")})
        GROUP BY skill`, [workspace ?? null, ...batch]);
      for (const row of rows) {
        ratings.set(String(row.skill), {
          average: Number(row.average), count: Number(row.votes),
          mine: row.mine === null ? null : Number(row.mine),
        });
      }
    }
    return Object.fromEntries(requested.map(([key, skill]) =>
      [key, ratings.get(skill) ?? { average: null, count: 0, mine: null }]));
  }

  async set(key: string, workspace: string, rating: number | null): Promise<SkillRating> {
    const skill = canonicalSkillKey(key);
    if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
      throw new WorkspaceError("Choose a whole number of stars from 1 to 5.", 400);
    }
    return this.db.transaction(workspace, true, async tx => {
      if (rating === null) {
        await tx.query("DELETE FROM nimoros.skill_ratings WHERE skill = ? AND workspace = ?", [skill, workspace]);
      } else {
        await tx.query(`INSERT INTO nimoros.skill_ratings (skill, workspace, rating) VALUES (?, ?, ?)
          ON CONFLICT (skill, workspace) DO UPDATE SET rating = excluded.rating`, [skill, workspace, rating]);
      }
      return (await new SkillRatingStore(tx).list([skill], workspace))[skill];
    });
  }
}

export const getSkillRatingStore = () => new SkillRatingStore(getWorkspaceDatabase());
