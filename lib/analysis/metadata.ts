import { operationLabels, type AccessOperation, type AuthorStatement, type Coverage } from "../model";
import { fenceFormat, manifestName, type SourceFile, type SourceFiles } from "./source";

import { exactOrigin } from "../evaluation";

function operations(value: unknown): AccessOperation[] | undefined {
  if (Array.isArray(value) && value.every(item => typeof item === "string" && Object.hasOwn(operationLabels, item))) {
    return [...new Set(value)] as AccessOperation[];
  }
}

function frontmatter(markdown: string): string[] {
  const lines = markdown.split(/\r?\n/);
  const closing = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  return lines[0]?.trim() === "---" && closing > 0 ? lines.slice(1, closing) : [];
}

function declarationFromSkill(markdown: string) {
  const lines = frontmatter(markdown);
  const start = lines.findIndex(line => /^capabilities\s*:/.test(line));
  if (start < 0) return null;
  const value = lines[start].split(":").slice(1).join(":").trim();
  const unquote = (entry: string) => entry.trim().replace(/^(['"])(.*)\1$/, "$2");
  if (/^\[.*\]$/.test(value)) return operations(value === "[]" ? [] : value.slice(1, -1).split(",").map(unquote));
  if (value) return undefined;
  const entries = [];
  for (const line of lines.slice(start + 1)) {
    const entry = /^\s*-\s+(.+)$/.exec(line);
    if (!entry) break;
    entries.push(unquote(entry[1]));
  }
  return entries.length ? operations(entries) : undefined;
}

const toolNames = new Set(["Read", "Write", "Edit", "Bash", "Grep", "Glob", "WebFetch", "WebSearch", "Task", "Agent", "NotebookEdit"]);

function tools(value: unknown) {
  const names = Array.isArray(value) ? value : typeof value === "string" ? value.replace(/^\[|\]$/g, "").split(/[ ,]+/) : [];
  return [...new Set(names.filter(name => typeof name === "string" && name.length > 0)
    .map(name => toolNames.has(name) ? name : "Other tool"))];
}

function destinations(value: unknown): AuthorStatement["credentialDestinations"] {
  if (!Array.isArray(value) || value.length > 64) return null;
  const result = [];
  for (const item of value) {
    if (!item || typeof item.reference !== "string" || !/^[A-Z_][A-Z0-9_]{0,79}$/.test(item.reference) ||
      typeof item.origin !== "string") return null;
    const origin = exactOrigin(item.origin);
    if (!origin) return null;
    result.push({ reference: item.reference, origin });
  }
  return result;
}

export function readSkillMetadata(source: SourceFiles, coverage: Coverage) {
  const scope = source.scope ? source.scope + "/" : "";
  const authorStatements: AuthorStatement[] = [];
  if (source.manifest !== undefined) {
    const file = scope + manifestName;
    try {
      const manifest = JSON.parse(source.manifest);
      if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error();
      const at = (key: string) => Math.max(1, source.manifest!.split(/\r?\n/).findIndex(line => line.includes('"' + key + '"')) + 1);
      if ("capabilities" in manifest) authorStatements.push({ file, line: at("capabilities"), operations: operations(manifest.capabilities) ?? null });
      if ("credentialDestinations" in manifest) authorStatements.push({ file, line: at("credentialDestinations"), credentialDestinations: destinations(manifest.credentialDestinations) });
    } catch {
      authorStatements.push({ file, line: 1, operations: null });
    }
  }
  if (source.skill !== undefined) {
    const lines = frontmatter(source.skill);
    const file = scope + "SKILL.md";
    const index = lines.findIndex(line => /^capabilities\s*:/.test(line));
    if (index >= 0) {
      const duplicate = lines.slice(index + 1).some(line => /^capabilities\s*:/.test(line));
      authorStatements.push({ file, line: index + 2, operations: duplicate ? null : declarationFromSkill(source.skill) ?? null });
    }
    const target = lines.findIndex(line => /^credentialDestinations\s*:/.test(line));
    if (target >= 0) {
      let claims: AuthorStatement["credentialDestinations"] = null;
      try {
        const inline = lines[target].replace(/^credentialDestinations\s*:/, "").trim();
        claims = destinations(JSON.parse(inline));
      } catch { /* Unsupported declaration syntax is reflected in coverage. */ }
      authorStatements.push({ file, line: target + 2, credentialDestinations: claims });
    }
    const tool = lines.findIndex(line => /^allowed-tools\s*:/.test(line));
    if (tool >= 0) {
      const inline = lines[tool].replace(/^allowed-tools\s*:/, "").trim();
      const block: string[] = [];
      for (const line of lines.slice(tool + 1)) {
        const item = /^\s*-\s+(.+)$/.exec(line);
        if (!item) break;
        block.push(item[1].trim());
      }
      authorStatements.push({ file, line: tool + 2, toolPreapproval: tools(inline || block) });
    }
  }
  for (const item of authorStatements) {
    if ((item.operations === null || item.credentialDestinations === null) && !coverage.parseFailures.includes(item.file)) coverage.parseFailures.push(item.file);
  }
  const primary = authorStatements.find(item => item.operations !== undefined);
  const declaration = primary?.operations ?? null;
  const dependencies: Record<string, string> = {};
  if (source.packageMetadata !== undefined) {
    try {
      const pkg = JSON.parse(source.packageMetadata);
      for (const property of ["dependencies", "optionalDependencies", "peerDependencies"]) {
        for (const [name, range] of Object.entries(pkg?.[property] ?? {})) {
          if (Object.keys(dependencies).length >= 300) break;
          if (!/^(?:@[a-z\d_.-]+\/)?[a-z\d_.-]{1,64}$/i.test(name) || typeof range !== "string") continue;
          if (name === "__proto__" || name === "constructor" || name === "prototype") continue;
          dependencies[name] = /^[0-9a-z~^<>=* .|+-]{1,64}$/i.test(range) ? range : "Custom source";
        }
      }
    } catch { coverage.parseFailures.push(scope + "package.json"); }
  }
  return { declaration: declaration ?? null, declarationFile: declaration ? primary?.file : undefined, authorStatements, dependencies };
}

export function fencedSource(source: SourceFiles, coverage: Coverage): SourceFile[] {
  if (!source.skill) return [];
  const origin = source.scope ? source.scope + "/SKILL.md" : "SKILL.md";
  const lines = source.skill.split(/\r?\n/);
  const files: SourceFile[] = [];
  let fence: { marker: string; tag: string; start: number } | null = null;
  for (const [index, line] of lines.entries()) {
    const match = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (!match) continue;
    const [, marker, info] = match;
    if (!fence) {
      const tag = info.trim().split(/\s+/, 1)[0].replace(/^\{\./, "").replace(/\}$/, "");
      fence = { marker, tag, start: index + 1 };
      continue;
    }
    if (marker[0] !== fence.marker[0] || marker.length < fence.marker.length || info.trim()) continue;
    const text = lines.slice(fence.start, index).join("\n");
    const format = fenceFormat(fence.tag, text);
    if (format) {
      if (files.length === 24) { coverage.limits.push("Additional SKILL.md code fences exceeded the 24-block limit."); break; }
      files.push({
        path: `${origin}/block-${fence.start}.${format.extension}`,
        language: format.language, origin, lineOffset: fence.start, text,
      });
    }
    fence = null;
  }
  if (fence && files.length < 24 && fenceFormat(fence.tag, lines.slice(fence.start).join("\n"))) {
    coverage.parseFailures.push(`${origin}:${fence.start}`);
  }
  return files;
}
