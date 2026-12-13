import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { createJiti } from "jiti";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";

// Give high-latency connections time to establish before switching IP families.
setDefaultAutoSelectFamilyAttemptTimeout(1250);
const load = createJiti(import.meta.url);
const { fetchCollection, sources } = await load.import("../lib/server/skill-directory.ts");

async function refresh() {
  const [first, second, ...extra] = process.argv.slice(2);
  // Keep the original single-SHA command for the Anthropic collection.
  const singleRef = first && (first === "main" || /^[a-f0-9]{40}$/.test(first));
  const selected = singleRef ? "anthropics/skills" : first;
  const ref = singleRef ? first : second ?? "main";
  if (extra.length || (singleRef && second) || (selected && !sources.includes(selected)) ||
      (ref !== "main" && !/^[a-f0-9]{40}$/.test(ref))) {
    throw new Error("Pass a supported owner/repo and optionally a full 40-character commit SHA.");
  }
  const target = new URL("../lib/data/public-skill-directory.json", import.meta.url);
  const previous = JSON.parse(await readFile(target, "utf8"));
  const catalog = [];
  for (const slug of sources) {
    const saved = previous.collections?.find(entry => entry.slug === slug);
    if (selected && selected !== slug && saved) {
      catalog.push(saved);
      continue;
    }
    const { collection: entry, savedRevision } = await fetchCollection(slug, saved, slug === selected ? ref : "main", AbortSignal.timeout(60_000));
    if (savedRevision) throw new Error(`Cannot confirm the latest revision for ${slug}. Kept the previous directory.`);
    if (!entry.repositoryId) throw new Error(`Could not verify the public GitHub identity of ${slug}.`);
    const missing = entry.skills.filter(skill => !skill.description);
    if (missing.length) console.warn(`No description available for ${slug} · ${missing.map(s => s.scope).join(", ")}`);
    if (missing.length === entry.skills.length) throw new Error(`Failed to load descriptions from ${slug}.`);
    catalog.push(entry);
    console.log(`${slug} · ${entry.commit.slice(0, 12)} · ${entry.skills.length} skills · ${entry.skills.filter(s=>s.installs !== null).length} install counts · ${entry.forks ?? "unknown"} forks`);
  }
  const temp = new URL(`./directory-${randomUUID()}.tmp`, target);
  try {
    await writeFile(temp, JSON.stringify({ collections: catalog }, null, 2) + "\n", { flag: "wx" });
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
}

refresh().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
