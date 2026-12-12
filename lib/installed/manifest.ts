import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, type Stats, readSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { manifestDigest } from "./digest";
import { safeSourcePath, sensitivePath } from "../analysis/source";

export interface ManifestEntry { path: string; digest: string }
export interface CapturedFile extends ManifestEntry { bytes: Buffer; mode: number; originalPath: string }
export interface Capture { files: CapturedFile[]; digest: string | null; issues: string[]; skippedGit: boolean }

function stamp(stat: Stats) {
  return [stat.dev, stat.ino, stat.mode, stat.size, stat.ctimeMs, stat.mtimeMs].join("/");
}

export function readBoundedFile(filename: string, limit: number) {
  const before = lstatSync(filename);
  if (!before.isFile() || before.nlink > 1 || !(before.mode & 0o444)) throw new Error("unreadable");
  if (before.size > limit) throw new Error("limit");
  const descriptor = openSync(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const first = fstatSync(descriptor);
    if (stamp(first) !== stamp(before)) throw new Error("changed-during-scan");
    const bytes = Buffer.alloc(first.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(descriptor, bytes, offset, bytes.length - offset, offset);
      if (!count) throw new Error("changed-during-scan");
      offset += count;
    }
    if (stamp(fstatSync(descriptor)) !== stamp(first) || stamp(lstatSync(filename)) !== stamp(first)) {
      throw new Error("changed-during-scan");
    }
    return bytes;
  } finally {
    closeSync(descriptor);
  }
}

export function captureSkill(root: string): Capture {
  const files: CapturedFile[] = [];
  const issues = new Set<string>();
  const stamps = new Map<string, string>();
  const names = new Set<string>();
  const deadline = Date.now() + 10000;
  let visited = 0;
  let total = 0;
  let skippedGit = false;
  function walk(dir: string, parent: string, depth: number) {
    if (depth > 32 || Date.now() > deadline) { issues.add("limit"); return; }
    const stat = lstatSync(dir);
    if (!stat.isDirectory() || realpathSync(dir) !== dir || !(stat.mode & 0o444)) { issues.add("unreadable"); return; }
    stamps.set(dir, stamp(stat));
    const listing = opendirSync(dir);
    try {
      for (let entry = listing.readSync(); entry; entry = listing.readSync()) {
        if (++visited > 4096 || Date.now() > deadline) { issues.add("limit"); break; }
        if (!parent && entry.name === ".git" && entry.isDirectory()) { skippedGit = true; continue; }
        const path = (parent ? parent + "/" : "") + entry.name.normalize("NFC");
        const full = join(dir, entry.name);
        if (!safeSourcePath(path) || /[:\uFFFD]/u.test(path)) { issues.add("unsupported-path"); continue; }
        const portable = path.toLowerCase();
        if (names.has(portable)) { issues.add("duplicate-path"); continue; }
        names.add(portable);
        if (sensitivePath(path) || /^(?:\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.git)$/i.test(entry.name)) {
          issues.add("sensitive-file"); continue;
        }
        if (realpathSync(dir) !== dir) { issues.add("changed-during-scan"); break; }
        if (entry.isSymbolicLink()) { issues.add("link"); continue; }
        if (entry.isDirectory()) { walk(full, path, depth + 1); continue; }
        if (!entry.isFile()) { issues.add("special-file"); continue; }
        if (files.length >= 1024) { issues.add("limit"); break; }
        try {
          const initial = lstatSync(full);
          stamps.set(full, stamp(initial));
          const bytes = readBoundedFile(full, Math.min(4 * 1024 * 1024, 16 * 1024 * 1024 - total));
          total += bytes.length;
          files.push({ path, originalPath: relative(root, full).split(sep).join("/"), mode: initial.mode & 0o777, digest: createHash("sha256").update(bytes).digest("hex"), bytes });
        } catch (error) {
          const reason = error instanceof Error ? error.message : "";
          issues.add(["changed-during-scan", "limit"].includes(reason) ? reason : "unreadable");
        }
      }
    } finally { listing.closeSync(); }
  }
  try {
    walk(root, "", 0);
    for (const [path, initial] of stamps) {
      if (Date.now() > deadline) { issues.add("limit"); break; }
      if (stamp(lstatSync(path)) !== initial || realpathSync(path) !== path) { issues.add("changed-during-scan"); break; }
    }
  } catch { issues.add("unreadable"); }
  if (!files.some(file => file.path === "SKILL.md")) issues.add("missing-skill");
  files.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  return { files, digest: issues.size ? null : manifestDigest(files), issues: [...issues].sort(), skippedGit };
}

export function manifestChanges(before: ManifestEntry[], after: ManifestEntry[]) {
  const prior = new Map(before.map(file => [file.path, file.digest]));
  const next = new Map(after.map(file => [file.path, file.digest]));
  return {
    added: [...next.keys()].filter(path => !prior.has(path)).sort(),
    removed: [...prior.keys()].filter(path => !next.has(path)).sort(),
    changed: [...next.keys()].filter(path => prior.has(path) && prior.get(path) !== next.get(path)).sort(),
  };
}
