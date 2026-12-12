import Link from "next/link";
import { ArrowRight, ArrowUpRight, FileText } from "lucide-react";
import { skillDirectory } from "@/lib/explorer-directory";
import { explorerFilterKeys } from "@/lib/explorer";
import { repoName } from "./public-ui";

type DirectorySkill = (typeof skillDirectory.skills)[number];
type SearchParams = Record<string, string | string[] | undefined>;

function SkillList({ skills }: { skills: DirectorySkill[] }) {
  return <ul className="xp-skills">
    {skills.map(skill => <li key={skill.scope}>
      <a className="xp-skill-name" href={skill.sourceUrl} aria-label={`Read ${skill.name} on GitHub`}>
        <FileText size={16} aria-hidden="true" />{skill.name}
      </a>
      <Link className="xp-inspect" href={skill.inspectHref} prefetch={false} aria-label={`Inspect ${skill.name}`}>
        Inspect <ArrowRight size={13} aria-hidden="true"/>
      </Link>
    </li>)}
  </ul>;
}

export async function SkillDirectory({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const raw = await searchParams;
  const text = (Array.isArray(raw.skill) ? raw.skill[0] : raw.skill)?.trim().slice(0, 150) || "";
  const normalize = (value: string) => value.toLowerCase().replace(/[\s_-]+/g, "");
  const term = normalize(text);
  const matches = skillDirectory.skills.filter(skill => normalize(skill.name).includes(term));
  const visible = text ? matches : matches.slice(0, 6);
  const remaining = matches.slice(visible.length);
  const snapshotQuery = new URLSearchParams();
  for (const key of explorerFilterKeys) {
    const value = Array.isArray(raw[key]) ? raw[key][0] : raw[key];
    if (value) snapshotQuery.set(key, value);
  }
  const clearHref = `/explore${snapshotQuery.size ? "?" + snapshotQuery : ""}#skill-directory`;

  return <section id="skill-directory" className="xp-section xp-directory" aria-labelledby="directory-heading">
    <div className="xp-directory-heading">
      <h2 id="directory-heading">Skill directory <span className="xp-count">{matches.length}</span></h2>
      <a href="#published-snapshots">Published snapshots ↓</a>
    </div>
    <p>Read the skill instructions or inspect the code from{" "}
      <a href={`${skillDirectory.repository}/tree/${skillDirectory.commit}/skills`}>
        {repoName(skillDirectory.repository)} <ArrowUpRight size={13} aria-hidden="true"/>
      </a>{" "}at commit <code>{skillDirectory.commit.slice(0, 12)}</code>.
    </p>
    <form className="xp-directory-search" action="/explore#skill-directory" method="get" role="search" aria-label="Skill directory">
      {Array.from(snapshotQuery, ([name, value]) => <input key={name} type="hidden" name={name} value={value}/>)}
      <input type="search" name="skill" aria-label="Search skills by name" placeholder="Search skills by name" maxLength={150} defaultValue={text}/>
      <button type="submit" className="xp-primary">Search</button>
      {text && <Link href={clearHref} prefetch={false}>Clear search</Link>}
    </form>
    {visible.length ? <SkillList skills={visible}/> : <p>No skills match “{text}”.</p>}
    {remaining.length > 0 && <details className="xp-more-skills">
      <summary>More skills ({remaining.length})</summary>
      <SkillList skills={remaining}/>
    </details>}
  </section>;
}
