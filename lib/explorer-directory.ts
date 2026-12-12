import index from "./data/public-skill-directory.json";

const { repository, commit } = index;

export const skillDirectory = {
  repository,
  commit,
  skills: index.skills.map(name => {
    const scope = `skills/${name}`;
    const params = new URLSearchParams({ repository, ref: commit, scope });
    return {
      name, scope,
      sourceUrl: `${repository}/blob/${commit}/skills/${encodeURIComponent(name)}/SKILL.md`,
      inspectHref: `/app/inspect?${params}`,
    };
  }),
};
