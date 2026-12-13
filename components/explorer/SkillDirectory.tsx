import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, ChevronDown, FileCode2, FolderCode, GitCommitHorizontal, Github, SearchX, X } from "lucide-react";
import { getSkillDirectory, type DirectorySkill } from "@/lib/explorer-directory";
import type { ExplorerFilters } from "@/lib/explorer";
import { repoName } from "./public-ui";

function formatSize(bytes: number) {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function SkillList({ skills }: { skills: DirectorySkill[] }) {
  return <ul className="xp-skills">
    {skills.map(skill => {
      const Icon = skill.fileCount > 1 ? FolderCode : FileCode2;
      return <li key={skill.scope}>
        <a className="xp-skill-name" href={skill.sourceUrl} aria-label={`Read ${skill.name} on GitHub`}
          aria-describedby={`files-${skill.name}`}>
          <span className="xp-icon"><Icon size={21} strokeWidth={1.65} aria-hidden="true" /></span>
          <span>
            {skill.name} <ArrowUpRight size={14} aria-hidden="true" />
            <span className="xp-skill-meta" id={`files-${skill.name}`}>
              {skill.fileCount} {skill.fileCount === 1 ? "file" : "files"}
              {skill.totalBytes !== null && <> · {formatSize(skill.totalBytes)}</>}
            </span>
          </span>
        </a>
        <Link className="xp-inspect" href={skill.inspectHref} prefetch={false} aria-label={`Inspect ${skill.name}`}>
          Inspect <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </li>;
    })}
  </ul>;
}

const normalize = (value: string) => value.toLowerCase().replace(/[\s_-]+/g, "");

export async function SkillDirectory({ skill, filters }: { skill: string; filters: ExplorerFilters }) {
  const { skills, repository, commit, source } = await getSkillDirectory();
  const term = normalize(skill);
  const matches = skills.filter(entry => normalize(entry.name).includes(term));
  const visible = skill ? matches : matches.slice(0, 6);
  const remaining = matches.slice(visible.length);
  const query = new URLSearchParams(filters);
  const clearHref = `/explore${query.size ? "?" + query : ""}`;

  return <section id="skill-directory" className="xp-directory" aria-labelledby="directory-heading">
    <div className="xp-toolbar">
      <h2 id="directory-heading">Skill directory <span className="xp-count">{matches.length}</span></h2>
      <div className="xp-source">
        <a href={`${repository}/tree/${commit}/skills`}><Github size={16} aria-hidden="true" />{repoName(repository)}</a>
        <a href={`${repository}/commit/${commit}`} aria-label={`View commit ${commit} on GitHub`}>
          <GitCommitHorizontal size={16} aria-hidden="true" /><code>{commit.slice(0, 12)}</code>
        </a>
      </div>
      <a className="xp-jump" href="#published-snapshots">Published snapshots <ArrowDown size={15} aria-hidden="true" /></a>
    </div>
    {source === "bundled" && <p role="status" className="xp-note">
      We couldn’t refresh the directory from GitHub. Showing saved revision <code>{commit.slice(0, 12)}</code>.
    </p>}
    {skill && <div className="xp-query">
      <p role="status">{matches.length ? "Results for" : "No skills match"} “{skill}”</p>
      <Link prefetch={false} href={clearHref}>Clear search <X size={14} aria-hidden="true" /></Link>
    </div>}
    {visible.length ? <SkillList skills={visible}/> : <div className="xp-empty">
      <span className="xp-icon"><SearchX aria-hidden="true" /></span>
      <p>Try a different skill name or <Link href="/analyze">analyze a GitHub repository</Link>.</p>
    </div>}
    {remaining.length > 0 && <details className="xp-more-skills">
      <summary>
        <span>Show {remaining.length} more {remaining.length === 1 ? "skill" : "skills"}</span>
        <span>Show fewer skills</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <SkillList skills={remaining}/>
    </details>}
  </section>;
}
