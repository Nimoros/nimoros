import { getSkillDirectory } from "@/lib/explorer-directory";
import type { ExplorerFilters } from "@/lib/explorer";
import { SkillBrowser } from "./SkillBrowser";

export async function SkillDirectory({ skill, filters }: { skill: string; filters: ExplorerFilters }) {
  const { skills, saved } = await getSkillDirectory();
  const query = new URLSearchParams(filters);
  const clearHref = `/explore${query.size ? "?" + query : ""}`;
  return <SkillBrowser key={skill} skills={skills} saved={saved} search={skill} clearHref={clearHref} />;
}
