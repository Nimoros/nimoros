import { operationLabels, type AccessOperation, type Coverage } from "../model";
import { fenceFormat, manifestName, type SourceFile, type SourceFiles } from "./source";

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
  return operations(entries);
}

export function readSkillMetadata(source: SourceFiles, coverage: Coverage) {
  const scope = source.scope ? source.scope + "/" : "";
  const declaredAt = scope + (source.manifest !== undefined ? manifestName : "SKILL.md");
  let declaration: AccessOperation[] | null | undefined = null;
  if (source.manifest !== undefined) {
    try { declaration = operations(JSON.parse(source.manifest)?.capabilities); }
    catch { declaration = undefined; }
  } else if (source.skill !== undefined) declaration = declarationFromSkill(source.skill);
  if (declaration === undefined) coverage.parseFailures.push(declaredAt);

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
  return { declaration: declaration ?? null, declarationFile: declaration ? declaredAt : undefined, dependencies };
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
