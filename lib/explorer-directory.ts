import { cacheLife } from "next/cache";
import bundled from "./data/public-skill-directory.json";
import { fetchCollection, sources, type Collection } from "./server/skill-directory";

export async function readSkillDirectory(selected: readonly Collection[] = sources) {
  const results = await Promise.all(selected.map(async slug => {
    const saved = bundled.collections.find(entry => entry.slug === slug);
    const { collection, savedRevision, publisherVerified } = await fetchCollection(slug, saved);
    const { commit, forks, checkedAt, repositoryId } = collection;
    const repository = `https://github.com/${slug}`;
    const publisher = slug.split("/")[0];
    const skills = collection.skills.map(({ scope, name, fileCount, totalBytes, author, description, installs }) => {
      const params = new URLSearchParams({ repository, ref: commit, scope });
      return {
        key: slug + "/" + scope, name, scope, slug, publisher, publisherVerified, repository, commit, checkedAt,
        fileCount, totalBytes, author, description, installs, forks, savedRevision, repositoryId,
        sourceUrl: `${repository}/blob/${commit}/${scope.split("/").map(encodeURIComponent).join("/")}/SKILL.md`,
        inspectHref: `/app/inspect?${params}`,
      };
    });
    return { skills, saved: savedRevision ? slug : null };
  }));
  return {
    skills: results.flatMap(result => result.skills),
    saved: results.flatMap(result => result.saved ? [result.saved] : []),
  };
}

export type DirectorySkill = Awaited<ReturnType<typeof readSkillDirectory>>["skills"][number];

// Eight collections take 16–24 anonymous GitHub API calls per refresh. Keep the
// directory shared, with workspace-specific votes and reports outside the cache.
export async function getSkillDirectory() {
  "use cache";
  const directory = await readSkillDirectory();
  cacheLife({ stale: 30, revalidate: directory.saved.length ? 1800 : 3600, expire: 86400 });
  return directory;
}
