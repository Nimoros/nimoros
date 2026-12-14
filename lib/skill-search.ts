import type { DirectorySkill } from "./explorer-directory";
import type { SkillRating } from "./server/skill-ratings";

type SearchableSkill = Pick<DirectorySkill, "key" | "name" | "slug" | "scope" | "author" | "description" | "forks" | "installs">;
const normalize = (value: string) => value.toLowerCase().replace(/[\s_-]+/g, "");

export function matchingSkills<T extends SearchableSkill>(
  skills: readonly T[], search: string, sort: string, ratings: Record<string, SkillRating> | null,
) {
  const term = normalize(search);
  function relevance(skill: T) {
    if (!term || normalize(skill.name).includes(term)) return 2;
    if (normalize(skill.slug + "/" + skill.scope).includes(term) || normalize(skill.author ?? "").includes(term)) return 1;
    return normalize(skill.description ?? "").includes(term) ? 0 : -1;
  }
  const scores = new Map(skills.map(skill => [skill.key, relevance(skill)]));
  return skills.filter(skill => scores.get(skill.key)! >= 0).sort((a, b) => {
    if (sort === "relevance") {
      const difference = scores.get(b.key)! - scores.get(a.key)!;
      if (difference) return difference;
    }
    if (sort === "name") return a.name.localeCompare(b.name, "en");
    if (sort === "rating") {
      const left = ratings?.[a.key], right = ratings?.[b.key];
      const difference = (right?.average ?? 0) - (left?.average ?? 0) || (right?.count ?? 0) - (left?.count ?? 0);
      if (difference) return difference;
    }
    if (sort === "forks" && a.forks !== b.forks) return (b.forks ?? -1) - (a.forks ?? -1);
    return (b.installs ?? -1) - (a.installs ?? -1);
  });
}
