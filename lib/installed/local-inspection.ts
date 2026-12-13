import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { homedir } from "node:os";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { analyzeInWorker } from "../server/worker";
import { engineHashKey } from "../analysis/engine";
import { inspectionReport, inspectionEngine, inspectionRuleset } from "../analysis/report";
import { documentLimit, fileLimit, sourceLimit, totalSourceLimit, manifestLimit, decodeSource, sourceKind, inferredLanguage, isCodeKind, otherSource, type SourceFiles } from "../analysis/source";
import { hasPartialCoverage } from "../evaluation";
import type { Policy } from "../model";
import { readBoundedFile, type Capture } from "./manifest";
import type { InstalledLocation } from "./local-discovery";

export function inventoryPath(path: string) {
  // Preserve ordinary relative evidence names. Mask unusual names that could
  // contain identifiers, tokens or an accidentally embedded absolute path.
  const clean = path.split("/").map((part, index) => {
    if (part.toLowerCase() !== basename(homedir()).toLowerCase() && !(index === 0 && /^(?:Users|home|private|Volumes|mnt|etc|root)$/i.test(part)) &&
      part.length <= 60 && /^[a-zA-Z0-9_][a-zA-Z0-9_ .-]*$/.test(part) &&
      !/[A-Za-z0-9]{26,}|(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)/i.test(part)) return part;
    return "entry-" + createHash("sha256").update(part).digest("hex").slice(0, 12);
  }).join("/");
  return clean.length <= 300 ? clean : "entry-" + createHash("sha256").update(path).digest("hex").slice(0, 24);
}

function sourceFromCapture(capture: Capture): SourceFiles {
  const src: SourceFiles = { files: [], limits: [...capture.issues], unsupportedFiles: [], excludedFiles: [] };
  let total = 0;
  for (const file of capture.files) {
    const kind = sourceKind(file.path);
    if (!kind) { if (otherSource.test(file.path)) src.unsupportedFiles.push(file.path); continue; }
    const isCode = isCodeKind(kind);
    if (file.bytes.length > (isCode ? sourceLimit : manifestLimit) ||
      (isCode && (total + file.bytes.length > totalSourceLimit || src.files.length >= fileLimit))) {
      src.unsupportedFiles.push(file.path); continue;
    }
    try {
      const text = decodeSource(file.bytes);
      if (isCode) {
        const language = kind === "probe" ? inferredLanguage(file.path, text) : undefined;
        if (kind === "probe" && !language) continue;
        total += file.bytes.length;
        src.files.push({ path: file.path, text, language });
      } else if (kind === "document") {
        if ((src.documents?.length ?? 0) < documentLimit) (src.documents ??= []).push({ path: file.path, text });
        else src.unsupportedFiles.push(file.path);
      } else if (kind === "manifest" || kind === "skill" || kind === "packageMetadata") src[kind] = text;
      else src.files.push({ path: file.path, text });
    } catch { if (kind !== "probe") src.unsupportedFiles.push(file.path); }
  }
  return src;
}

export async function inspectCapture(capture: Capture, id: string, skill: InstalledLocation, workerEntry: URL, observedAt: string, policy: Policy | null) {
  const src = sourceFromCapture(capture);
  const name = localSkillName(skill, capture);
  const key = JSON.stringify([id, capture.digest, engineHashKey(inspectionEngine), inspectionRuleset, policy]);
  const reportId = "installed-" + createHash("sha256").update(key).digest("hex").slice(0, 32);
  const scan = await analyzeInWorker(src, new AbortController().signal, options => new Worker(workerEntry, options));
  const report = inspectionReport({ id: reportId, projectId: id, name, source: "local:" + name,
    version: "Installed snapshot", provenance: "local", digest: capture.digest ?? undefined }, scan, policy, observedAt);
  const partial = hasPartialCoverage(report);
  const policyResult = !policy ? "not-evaluated" : report.findings.some(f => f.status === "violation") ? "deny" :
    report.findings.some(f => f.status === "review") ? "review" : partial ? "unknown" : "allow";
  return { report, policyResult, coverage: partial ? "partial" : "complete" };
}

export function checkExternalLock(skill: InstalledLocation, capture: Capture, project: string) {
  const unknown = { externalLock: "unknown", sourceConfidence: "unknown" };
  const filename = [join(project, "skills-lock.json"), join(dirname(skill.path), "skills-lock.json")].find(path => lstatSync(path, { throwIfNoEntry: false }));
  if (!filename) return unknown;
  try {
    const lock = JSON.parse(readBoundedFile(filename, 512 * 1024).toString("utf8"));
    if (lock?.version !== 1 && lock?.version !== 2) return { ...unknown, externalLock: "unsupported" };
    const entry = lock.skills?.[basename(skill.path)];
    if (!entry || typeof entry !== "object") return unknown;
    const origin = entry.sourceType === "github" && typeof entry.source === "string" &&
      /^[a-zA-Z0-9-]{1,39}\/[a-zA-Z0-9_.-]{1,100}$/.test(entry.source) && !entry.source.includes("..") ? "https://github.com/" + entry.source : undefined;
    const directory = typeof entry.skillPath === "string" && /^(?:[\w.-]+\/)*SKILL\.md$/.test(entry.skillPath) &&
      !entry.skillPath.split("/").includes("..") ? dirname(entry.skillPath) : undefined;
    const meta = { source: origin, directory, sourceConfidence: origin ? "lock-reference" : "unknown" };
    if (!capture.digest || !/^[a-f0-9]{64}$/i.test(entry.computedHash)) return { ...meta, externalLock: "unverified" };
    const hash = createHash("sha256");
    if (lock.version === 1) {
      for (const file of [...capture.files].sort((a, b) => a.originalPath.localeCompare(b.originalPath))) {
        if (!file.path.split("/").includes("node_modules")) hash.update(file.originalPath).update(file.bytes);
      }
    } else {
      for (const file of [...capture.files].sort((a, b) => Buffer.compare(Buffer.from(a.originalPath), Buffer.from(b.originalPath)))) {
        if (basename(file.path) === "metadata.json" || file.path.split("/").some(part => ["__pycache__", "__pypackages__"].includes(part))) continue;
        const bytes = file.bytes.includes(0) ? file.bytes : Buffer.from(file.bytes.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
        hash.update(file.originalPath).update("\0").update(String(bytes.length)).update("\0").update(bytes);
      }
    }
    return { ...meta, externalLock: hash.digest("hex") === entry.computedHash.toLowerCase() ? "matches" : "modified" };
  } catch { return { ...unknown, externalLock: "unverified" }; }
}

export function localSkillName(location: InstalledLocation, captured: Capture) {
  const markdown = captured.files.find(file => file.path === "SKILL.md")?.bytes.subarray(0, manifestLimit).toString("utf8");
  const body = /^---\r?\n([\s\S]{0,8192}?)\r?\n---(?:\r?\n|$)/.exec(markdown ?? "");
  const name = body && /^name:[ \t]*["']?([A-Za-z0-9][\w .-]{0,98})["']?[ \t]*\r?$/m.exec(body[1])?.[1]?.trim();
  return name ? inventoryPath(name) : inventoryPath(location.name);
}

// Only read bounded, fixed metadata from the current project's own .git directory.
// Linked worktrees, credential-bearing remotes and arbitrary git configuration
// are intentionally left unknown. This never invokes Git or its hooks.
export function projectGitIdentity(skill: InstalledLocation, project: string) {
  const git = join(project, ".git");
  try {
    const scope = relative(project, skill.path).split(sep).join("/");
    if (scope === ".." || scope.startsWith("../") || isAbsolute(scope) || realpathSync(git) !== git || !lstatSync(git).isDirectory()) return;
    const config = readBoundedFile(join(git, "config"), 128 * 1024).toString("utf8");
    const section = /(?:^|\n)\s*\[remote "origin"\]\s*\n([^[]*)/i.exec(config);
    const url = section && /^\s*url\s*=\s*(?:https:\/\/github\.com\/|git@github\.com:)([A-Za-z0-9-]{1,39}\/[\w.-]{1,100})\s*$/im.exec(section[1])?.[1];
    if (!url || url.includes("..")) return;
    let revision = readBoundedFile(join(git, "HEAD"), 1024).toString("utf8").trim();
    if (revision.startsWith("ref: ")) {
      const ref = revision.slice(5);
      if (!/^refs\/heads\/[\w./-]+$/.test(ref) || ref.split("/").some(part => !part || part === "." || part === "..")) return;
      const path = join(git, ref);
      if (!existsSync(path)) {
        const line = readBoundedFile(join(git, "packed-refs"), 256 * 1024).toString("utf8").split("\n").find(line => line.slice(41) === ref);
        revision = line?.slice(0, 40) || "";
      } else {
        if (realpathSync(path) !== path) return;
        revision = readBoundedFile(path, 256).toString("utf8").trim();
      }
    }
    if (!/^[a-f0-9]{40}$/.test(revision)) return;
    return { source: "https://github.com/" + url.replace(/\.git$/, ""), directory: scope || ".", revision };
  } catch { return; }
}
