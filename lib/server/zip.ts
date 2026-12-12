import { buffer as readStream } from "node:stream/consumers";
import { crc32 } from "node:zlib";
import { fromBufferPromise, type Entry, type ZipFile } from "yauzl";
import {
  decodeSource, documentLimit, fileLimit, ignoredDirectories, inferredLanguage, isCodeKind, listLimit, manifestLimit, otherSource, safeSourcePath,
  sensitivePath, sourceKind, sourceLimit, totalSourceLimit, type SourceFiles,
} from "../analysis/source";
import { WorkspaceError } from "./http";

export const zipUploadLimit = 16 * 1024 * 1024;
const expandedLimit = 48 * 1024 * 1024;
const entryLimit = 12_000;
const invalidZip = "The ZIP file is damaged or unsupported. Create a new ZIP and try again.";

async function fileEntries(zip: ZipFile) {
  if (zip.entryCount > entryLimit) throw new WorkspaceError("The ZIP exceeds the 12,000-entry limit.", 413);
  const entries = new Map<string, Entry>();
  let expanded = 0;
  let compressed = 0;
  for await (const entry of zip.eachEntry()) {
    expanded += entry.uncompressedSize;
    compressed += entry.compressedSize;
    if (expanded > expandedLimit) throw new WorkspaceError("The expanded ZIP exceeds the 48 MB limit.", 413);
    if (compressed > zip.fileSize) throw new WorkspaceError(invalidZip, 400);
    const path = entry.fileName.replace(/^(?:\.\/)+/, "").replace(/\/$/, "");
    if (!path && entry.fileName.endsWith("/")) continue;
    if (!safeSourcePath(path)) throw new WorkspaceError("The ZIP contains an invalid file path.", 400);
    if (entry.fileName.endsWith("/") || (entry.externalFileAttributes & 0x10)) continue;
    const parts = path.split("/");
    if (parts.includes("__MACOSX") || parts.at(-1) === ".DS_Store" || parts.at(-1)?.startsWith("._")) continue;
    if (entry.isEncrypted()) throw new WorkspaceError("Upload a ZIP without password protection.", 400);
    if (entries.has(path)) throw new WorkspaceError("The ZIP contains duplicate file paths.", 400);
    // Filename and ZIP64 attributes are already decoded. Keep only the metadata needed to open file streams.
    entry.extraFields = [];
    entry.fileComment = entry.comment = "";
    entries.set(path, entry);
  }
  return entries;
}

async function inventory(zip: ZipFile): Promise<SourceFiles> {
  const entries = await fileEntries(zip);
  const paths = [...entries.keys()].sort();
  // GitHub downloads and desktop archivers often wrap the entire project in one folder.
  const firstFolder = paths[0]?.split("/")[0];
  const prefix = firstFolder && !ignoredDirectories.has(firstFolder) && paths.every(path => path.startsWith(firstFolder + "/"))
    ? firstFolder + "/" : "";
  const excludedFiles: string[] = [];
  const source: SourceFiles = { files: [], unsupportedFiles: [], limits: [], excludedFiles };
  let selectedBytes = 0;
  let omitted = 0;
  let skipped = 0;
  function skip(path: string) {
    skipped++;
    if (source.unsupportedFiles.length < listLimit) source.unsupportedFiles.push(path);
  }
  for (const name of paths) {
    const entry = entries.get(name)!;
    const path = name.slice(prefix.length);
    const fileType = (entry.externalFileAttributes >>> 16) & 0o170000;
    if (sensitivePath(path) || path.split("/").some(part => ignoredDirectories.has(part)) || (fileType && fileType !== 0o100000)) {
      if (excludedFiles.length < listLimit) excludedFiles.push(path);
      continue;
    }
    const kind = sourceKind(path);
    if (!kind) {
      if (otherSource.test(path)) skip(path);
      continue;
    }
    if (kind === "document" && ((source.documents?.length ?? 0) >= documentLimit || entry.uncompressedSize > manifestLimit || !entry.canDecodeFileData())) continue;
    if (!entry.canDecodeFileData()) {
      if (kind === "probe") continue;
      throw new WorkspaceError("Use a ZIP with stored or deflated source files.", 400);
    }
    if (entry.uncompressedSize > (isCodeKind(kind) ? sourceLimit : manifestLimit)) {
      if (kind !== "probe") skip(path);
      continue;
    }
    if (isCodeKind(kind) && (source.files.length >= fileLimit || selectedBytes + entry.uncompressedSize > totalSourceLimit)) {
      omitted++;
      continue;
    }
    // yauzl enforces the declared byte count while inflating. Only bounded, selected entries reach this point.
    const bytes = await readStream(await zip.openReadStreamPromise(entry));
    if (crc32(bytes) !== entry.crc32) throw new WorkspaceError(invalidZip, 400);
    let text: string;
    try { text = decodeSource(bytes); }
    catch { if (kind !== "probe") skip(path); continue; }
    if (isCodeKind(kind)) {
      const language = kind === "probe" ? inferredLanguage(path, text) : undefined;
      if (kind === "probe" && !language) continue;
      selectedBytes += bytes.length;
      source.files.push({ path, text, ...(language ? { language } : {}) });
    } else if (kind === "document") (source.documents ??= []).push({ path, text });
    else source[kind] = text;
  }
  if (omitted) source.limits.push(`${omitted} supported ${omitted === 1 ? "file" : "files"} exceeded the ${fileLimit}-file or 10 MB cumulative source limit.`);
  if (skipped > source.unsupportedFiles.length) source.limits.push(`${skipped - source.unsupportedFiles.length} additional skipped files are outside the displayed list.`);
  if (!source.files.length && source.skill === undefined && source.manifest === undefined && source.packageMetadata === undefined) {
    throw new WorkspaceError("No supported files found. Include source code, SKILL.md, or root project metadata in the ZIP.", 400);
  }
  return source;
}

export async function readZipSource(bytes: Buffer): Promise<SourceFiles> {
  if (bytes.length > zipUploadLimit) throw new WorkspaceError("The ZIP exceeds the 16 MB upload limit.", 413);
  let zip: ZipFile | undefined;
  try {
    zip = await fromBufferPromise(bytes, { strictFileNames: true, validateEntrySizes: true });
    return await inventory(zip);
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError(invalidZip, 400);
  } finally {
    zip?.close();
  }
}
