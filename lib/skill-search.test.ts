import assert from "node:assert/strict";
import { test } from "node:test";
import { matchingSkills } from "./skill-search";

test("explicit directory sorts take precedence over search relevance across all matches", () => {
  const base = { slug: "openai/skills", scope: "skills/tool", description: null, author: null } as const;
  const skills = [
    { ...base, key: "name", name: "react-tools", installs: 5, forks: 20 },
    { ...base, key: "author", name: "zip", author: "React team", installs: 9, forks: 25 },
    { ...base, key: "description", name: "apps", description: "For React", installs: 4, forks: 30 },
    { ...base, key: "other", name: "calendar", installs: 100, forks: 100 },
  ];
  const ratings = {
    name: { average: 4, count: 1, mine: null },
    author: { average: 5, count: 1, mine: null },
    description: { average: 4, count: 2, mine: null },
  };
  const order = (sort: string) => matchingSkills(skills, "React", sort, ratings).map(skill => skill.key);
  assert.deepEqual(order("relevance"), ["name", "author", "description"]);
  assert.deepEqual(order("name"), ["description", "name", "author"]);
  assert.deepEqual(order("installs"), ["author", "name", "description"]);
  assert.deepEqual(order("forks"), ["description", "author", "name"]);
  assert.deepEqual(order("rating"), ["author", "description", "name"]);
  assert.equal(matchingSkills(skills, "", "installs", null)[0].key, "other");
});
