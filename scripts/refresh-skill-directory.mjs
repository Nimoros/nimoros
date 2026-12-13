import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url);
const { fetchSkillIndex } = await load.import("../lib/server/skill-directory.ts");

async function refresh() {
  const [ref, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error("Pass main or a full 40-character commit SHA.");
  const index = await fetchSkillIndex(ref, AbortSignal.timeout(30_000));
  const target = new URL("../lib/data/public-skill-directory.json", import.meta.url);
  const temp = new URL(`./directory-${randomUUID()}.tmp`, target);
  try {
    await writeFile(temp, JSON.stringify(index, null, 2) + "\n", { flag: "wx" });
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
  console.log(`Indexed ${index.skills.length} skills from ${index.repository} at ${index.commit}.`);
}

refresh().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
