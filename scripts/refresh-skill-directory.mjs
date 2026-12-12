import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";

const repository = "anthropics/skills";
const gitHash = /^[a-f0-9]{40}$/;

async function request(path) {
  const response = await fetch(`https://api.github.com/repos/${repository}/${path}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "nimoros-explorer-directory" },
    signal: AbortSignal.timeout(30_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for ${path}.`);
  return response.json();
}

async function refresh() {
  const [ref = "main", ...extra] = process.argv.slice(2);
  if (extra.length || (ref !== "main" && !gitHash.test(ref))) {
    throw new Error("Pass main or a full 40-character commit SHA.");
  }
  const head = await request(`commits/${ref}`);
  const commit = head.sha;
  const treeHash = head.commit?.tree?.sha;
  if (!gitHash.test(commit) || !gitHash.test(treeHash) || (ref !== "main" && commit !== ref)) {
    throw new Error("GitHub did not return the requested commit and tree.");
  }
  const tree = await request(`git/trees/${treeHash}?recursive=1`);
  if (tree.sha !== treeHash || tree.truncated !== false || !Array.isArray(tree.tree)) {
    throw new Error("GitHub did not return a complete tree for the pinned revision.");
  }

  const skills = [];
  for (const entry of tree.tree) {
    if (entry.type !== "blob" || !["100644", "100755"].includes(entry.mode)) continue;
    const match = /^skills\/([^/]+)\/SKILL\.md$/.exec(entry.path);
    if (!match) continue;
    const name = match[1];
    if (!/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(name)) {
      throw new Error("A skill directory has an unsupported name. Review the upstream tree before updating.");
    }
    skills.push(name);
  }
  if (!skills.length || new Set(skills).size !== skills.length) {
    throw new Error("The tree contained no skills or returned duplicate skill paths.");
  }
  const index = { repository: `https://github.com/${repository}`, commit, skills: skills.sort() };
  const target = new URL("../lib/data/public-skill-directory.json", import.meta.url);
  const temp = new URL(`./directory-${randomUUID()}.tmp`, target);
  try {
    await writeFile(temp, JSON.stringify(index, null, 2) + "\n", { flag: "wx" });
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
  console.log(`Indexed ${skills.length} skills from ${repository} at ${commit}.`);
}

refresh().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
