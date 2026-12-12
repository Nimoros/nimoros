import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  decodeSource, documentLimit, fileLimit, ignoredDirectories, inferredLanguage, isCodeKind, listLimit, manifestLimit, otherSource,
  safeSourcePath, sensitivePath, sourceKind, sourceLimit, sourceProbeBytes, totalSourceLimit, type SourceFiles,
} from "./source";

function readSource(filename: string, limit: number, probePath?: string) {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.size > limit) return undefined;
    let language: string | undefined;
    if (probePath) {
      const head = Buffer.alloc(Math.min(stat.size, sourceProbeBytes));
      const count = readSync(descriptor, head, 0, head.length, 0);
      language = inferredLanguage(probePath, head.toString("utf8", 0, count));
      if (!language) return;
    }
    const bytes = Buffer.alloc(stat.size + 1);
    let total = 0;
    while (total < bytes.length) {
      const count = readSync(descriptor, bytes, total, bytes.length - total, null);
      if (count === 0) break;
      total += count;
    }
    if (total === stat.size) return { text: decodeSource(bytes.subarray(0, total)), language, size: total };
  } catch { /* Unreadable and non-UTF-8 sources are recorded in coverage. */ }
  finally { if (descriptor !== undefined) closeSync(descriptor); }
}

export function readLocalSource(input: string): SourceFiles {
  const root = resolve(input);
  const stat = lstatSync(root);
  if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) throw new Error("Choose a regular source file or directory.");

  const source: SourceFiles = { files: [], unsupportedFiles: [], excludedFiles: [], limits: [] };
  let totalBytes = 0;
  let visited = 0;
  let omitted = 0;

  function inspect(filename: string, path: string, regular: boolean) {
    if (!safeSourcePath(path) || sensitivePath(path)) {
      if (source.excludedFiles!.length < listLimit) source.excludedFiles!.push(path.slice(0, 512));
      return;
    }
    const kind = sourceKind(path);
    if (!kind && !otherSource.test(path)) return;
    if (isCodeKind(kind) && (source.files.length >= fileLimit || totalBytes >= totalSourceLimit)) { omitted++; return; }
    if (kind === "document" && (source.documents?.length ?? 0) >= documentLimit) return;
    const limit = isCodeKind(kind) ? Math.min(sourceLimit, totalSourceLimit - totalBytes) : manifestLimit;
    const entry = regular && kind ? readSource(filename, limit, kind === "probe" ? path : undefined) : undefined;
    if (!entry) {
      if (kind !== "document" && kind !== "probe" && source.unsupportedFiles.length < listLimit) source.unsupportedFiles.push(path);
      return;
    }
    if (isCodeKind(kind)) {
      totalBytes += entry.size;
      source.files.push({ path, text: entry.text, ...(entry.language ? { language: entry.language } : {}) });
    } else if (kind === "document") (source.documents ??= []).push({ path, text: entry.text });
    else if (kind) source[kind] = entry.text;
  }

  function walk(directory: string, parent = "") {
    if (parent.split("/").length >= 40) { omitted++; return; }
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (++visited > 12000) return;
      const path = parent ? parent + "/" + entry.name : entry.name;
      const filename = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (ignoredDirectories.has(entry.name)) {
          if (source.excludedFiles!.length < listLimit) source.excludedFiles!.push(path);
        } else if (safeSourcePath(path)) walk(filename, path);
      } else inspect(filename, path, entry.isFile());
    }
  }
  if (stat.isFile()) inspect(root, basename(root), true);
  else walk(root);
  if (omitted) source.limits.push(`${omitted} entries exceeded the local file, source size, or directory depth limits.`);
  if (visited > 12000) source.limits.push("The local inventory reached the 12,000-entry limit.");
  return source;
}
