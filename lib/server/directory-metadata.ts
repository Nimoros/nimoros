import { decodeSource, sourceLimit } from "../analysis/source";
import { parseRepositoryInput, parseRepositoryScope } from "../repository";
import { readBytes } from "./http";

export interface DirectoryMetadata {
  name: string | null;
  description: string | null;
  author: string | null;
}

function displayText(value: string, max: number) {
  const text = value.replace(/[\p{Cc}\p{Bidi_Control}]/gu, " ").replace(/\s+/g, " ").trim();
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max - 1).join("").trimEnd() + "…" : text || null;
}

// A narrow scalar reader for public card text. Do not expand YAML tags, aliases,
// collections, or Markdown instructions from untrusted repositories.
function scalar(first: string, continuation: string[], limit: number) {
  const tail = continuation.map(line => line.trim());
  if (/^[>|](?:[+-]?[1-9]?|[1-9][+-])(?:\s+#.*)?$/.test(first)) {
    return displayText(tail.join(" "), limit);
  }
  const value = [first, ...tail.filter(line => !line.startsWith("#"))].join(" ").trim();
  if (value.startsWith('"')) {
    const quoted = /^("(?:[^"\\]|\\.)*")(?:\s+#.*)?$/.exec(value);
    if (!quoted) return null;
    try {
      return displayText(JSON.parse(quoted[1]), limit);
    } catch { return null; }
  }
  if (value.startsWith("'")) {
    const match = /^'((?:[^']|'')*)'(?:\s+#.*)?$/.exec(value);
    return match ? displayText(match[1].replaceAll("''", "'"), limit) : null;
  }
  const plain = value.replace(/(?:^|\s)#.*$/, "").trim();
  if (!first && /^[\w.-]+\s*:(?:\s|$)/.test(plain)) return null;
  if (/^(?:[!&*{\[>|]|-\s|(?:~|null|true|false)$)/i.test(plain)) return null;
  return displayText(plain, limit);
}

export function parseDirectoryMetadata(markdown: string): DirectoryMetadata {
  const result: DirectoryMetadata = { name: null, author: null, description: null };
  const lines = markdown.slice(0, 32 * 1024).replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0].trimEnd() !== "---") return result;
  const end = lines.findIndex((line, i) => i > 0 && /^(?:---|\.\.\.)\s*$/.test(line));
  if (end < 0) return result;

  let nestedAuthor: string | null = null;
  for (let i = 1; i < end; i++) {
    const field = /^(name|description|author|metadata)\s*:(.*)$/.exec(lines[i]);
    if (!field) continue;
    const [, key, raw] = field;
    const children: string[] = [];
    while (i + 1 < end && /^(?:\s|#|$)/.test(lines[i + 1])) {
      const child = lines[++i];
      if (child.trim() && !child.startsWith("#")) children.push(child);
    }
    if (key === "name") result.name = scalar(raw.trim(), children, 128);
    if (key === "description") result.description = scalar(raw.trim(), children, 1024);
    if (key === "author") result.author = scalar(raw.trim(), children, 100);
    if (key === "metadata" && (!raw.trim() || raw.trim().startsWith("#"))) {
      const entries = children.filter(line => !line.trimStart().startsWith("#"));
      const indent = entries[0]?.search(/\S/);
      const index = entries.findIndex(line => line.search(/\S/) === indent && /^\s+author\s*:/.test(line));
      if (index >= 0) {
        const entry = entries[index];
        const nested: string[] = [];
        for (let j = index + 1; j < entries.length && entries[j].search(/\S/) > indent; j++) nested.push(entries[j]);
        nestedAuthor = scalar(entry.slice(entry.indexOf(":") + 1).trim(), nested, 100);
      }
    }
  }
  return { ...result, author: result.author ?? nestedAuthor };
}

export async function fetchDirectoryMetadata(repository: string, commit: string, scope: string, signal?: AbortSignal) {
  const ref = parseRepositoryInput(repository, commit);
  if (repository !== `https://github.com/${ref.owner}/${ref.repository}` ||
    !/^[0-9a-f]{40}$/.test(commit) || parseRepositoryScope(scope) !== scope) {
    throw new Error("Expected a pinned public GitHub skill directory.");
  }
  const directory = scope ? scope.split("/").map(encodeURIComponent).join("/") + "/" : "";
  const url = `https://raw.githubusercontent.com/${ref.owner}/${ref.repository}/${commit}/${directory}SKILL.md`;
  const timeout = AbortSignal.timeout(5_000);
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    redirect: "error",
    credentials: "omit",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`GitHub returned HTTP ${response.status} for skill metadata.`);
  }
  const bytes = await readBytes(response, sourceLimit, "The public skill document exceeded the size limit.");
  return parseDirectoryMetadata(decodeSource(bytes));
}
