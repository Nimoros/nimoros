import { lstatSync, opendirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { within } from "./local-state";

export type Scope = "project" | "global" | "explicit";
export interface SkillRoot { path: string; agents: string[]; scope: Scope; anchor?: string }
export interface InstalledLocation extends SkillRoot { name: string }
export const layouts = [
  { directory: ".agents/skills", agents: ["Agent Skills", "Codex", "Cursor", "GitHub Copilot", "OpenClaw"], project: true, global: true },
  { directory: ".claude/skills", agents: ["Claude Code", "GitHub Copilot"], project: true, global: false },
  { directory: ".claude/skills", agents: ["Claude Code"], project: false, global: true },
  { directory: ".cursor/skills", agents: ["Cursor"], project: true, global: true },
  { directory: ".github/skills", agents: ["GitHub Copilot"], project: true, global: false },
  { directory: ".copilot/skills", agents: ["GitHub Copilot"], project: false, global: true },
  { directory: "skills", agents: ["OpenClaw"], project: true, global: false },
  { directory: ".openclaw/skills", agents: ["OpenClaw"], project: false, global: true },
];

export function skillRoots(paths: string[], global: boolean, cwd = process.cwd(), home = homedir()): SkillRoot[] {
  if (paths.length) return paths.map(path => {
    const requested = resolve(path);
    if (requested === dirname(requested) || requested === resolve(home)) throw new Error("Choose a dedicated skill directory.");
    return { path: requested, agents: ["Local"], scope: "explicit" };
  });
  return layouts.flatMap(layout => {
    const roots: SkillRoot[] = [];
    if (layout.project) roots.push({ path: join(realpathSync(cwd), layout.directory), agents: layout.agents, scope: "project", anchor: realpathSync(cwd) });
    if (global && layout.global) roots.push({ path: join(realpathSync(home), layout.directory), agents: layout.agents, scope: "global", anchor: realpathSync(home) });
    return roots;
  });
}

export function discover(roots: SkillRoot[]) {
  const result = new Map<string, InstalledLocation>();
  const issues = new Set<string>();
  const authorized = new Set<string>();
  const aliases: { target: string; root: SkillRoot }[] = [];
  const bases: string[] = [];
  const deadline = Date.now() + 12000;
  let visited = 0;
  function canonical(path: string) {
    return join(realpathSync(dirname(path)), basename(path));
  }
  for (const root of roots) {
    try {
      const full = canonical(root.path);
      if ((!root.anchor || full === root.path) && lstatSync(full).isDirectory() && realpathSync(full) === full) authorized.add(full);
      bases.push(full);
    } catch {
      bases.push(resolve(root.path));
    }
  }
  function walk(directory: string, root: SkillRoot, depth: number) {
    if (++visited > 4096 || depth > 16 || Date.now() > deadline || result.size >= 256) { issues.add("limit"); return; }
    try {
      const stat = lstatSync(directory);
      if (stat.isSymbolicLink()) {
        aliases.push({ target: realpathSync(directory), root });
        return;
      }
      if (!stat.isDirectory() || realpathSync(directory) !== directory || !(stat.mode & 0o444)) { issues.add("unreadable"); return; }
      const skill = lstatSync(join(directory, "SKILL.md"), { throwIfNoEntry: false });
      if (skill?.isFile()) {
        const prior = result.get(directory);
        if (prior) prior.agents = [...new Set([...prior.agents, ...root.agents])].sort();
        else result.set(directory, { ...root, path: directory, name: basename(directory) });
        return;
      }
      if (skill) issues.add(skill.isSymbolicLink() ? "link" : "special-file");
      const listing = opendirSync(directory);
      try {
        for (let entry = listing.readSync(); entry; entry = listing.readSync()) {
          if (++visited > 4096 || Date.now() > deadline) { issues.add("limit"); break; }
          if (entry.name.startsWith(".") || ["node_modules", "target", "dist", "vendor", "build"].includes(entry.name)) continue;
          if (entry.isDirectory() || entry.isSymbolicLink()) walk(join(directory, entry.name), root, depth + 1);
          else if (!entry.isFile()) issues.add("special-file");
        }
      } finally { listing.closeSync(); }
    } catch { issues.add("unreadable"); }
  }
  for (const [i, root] of roots.entries()) {
    const base = bases[i];
    try {
      const stat = lstatSync(base, { throwIfNoEntry: false });
      if (!stat) { if (root.scope === "explicit") issues.add("missing-skill"); continue; }
      if (stat.isSymbolicLink()) { aliases.push({ target: realpathSync(base), root }); continue; }
      if (authorized.has(base)) walk(base, root, 0);
      else issues.add("link");
    } catch { issues.add("unreadable"); }
  }
  for (const { target, root } of aliases) {
    const matches = [...result].filter(([directory]) => within(target, directory));
    if (matches.length && [...authorized].some(base => within(base, target))) {
      for (const [, skill] of matches) skill.agents = [...new Set([...skill.agents, ...root.agents])].sort();
    } else issues.add("link");
  }
  return { skills: [...result.values()].sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path))), issues: [...issues].sort(), bases };
}
