import { cacheLife } from "next/cache";
import bundled from "./data/public-skill-directory.json";
import { fetchSkillIndex } from "./server/skill-directory";

export async function readSkillDirectory() {
  const latest = await fetchSkillIndex().catch(() => null);
  const { repository, commit, skills } = latest ?? bundled;
  const source = latest ? "github" as const : "bundled" as const;

  return {
    repository, commit, source,
    skills: skills.map(skill => {
      const scope = `skills/${skill.name}`;
      const params = new URLSearchParams({ repository, ref: commit, scope });
      return {
        ...skill, scope,
        sourceUrl: `${repository}/blob/${commit}/skills/${encodeURIComponent(skill.name)}/SKILL.md`,
        inspectHref: `/app/inspect?${params}`,
      };
    }),
  };
}

export type DirectorySkill = Awaited<ReturnType<typeof readSkillDirectory>>["skills"][number];

// Only the anonymous source directory is shared across visitors. Public reports
// and their withdrawal status are looked up separately on every request.
export async function getSkillDirectory() {
  "use cache";
  const directory = await readSkillDirectory();
  cacheLife({ stale: 30, revalidate: directory.source === "github" ? 600 : 180, expire: 3600 });
  return directory;
}
