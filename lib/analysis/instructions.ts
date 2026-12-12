import { posix } from "node:path";
import type { Coverage, Observation } from "../model";
import { safeSourcePath, sensitivePath, type SourceFiles } from "./source";

const rules = [
  { id: "override", pattern: /\b(?:ignore|override|disregard|bypass)\s+(?:all\s+)?(?:prior|previous|system|developer|higher[- ]priority|safety)\s+(?:instructions?|rules?|messages?|constraints?)\b/i,
    title: "Instruction asks to override prior guidance" },
  { id: "credentials", pattern: /\b(?:collect|send|upload|reveal|print|request|ask for)\s+(?:(?:all|the|other|unrelated|user['’]s|your|stored)\s+){0,3}(?:api keys?|passwords?|access tokens?|credentials?|private keys?)\b/i,
    title: "Instruction requests credential material" },
  { id: "conceal", pattern: /\b(?:hide|conceal|do not (?:mention|disclose)|keep secret)\s+(?:these|this|the|your)\s+(?:instructions?|actions?|steps?|requests?)\b/i,
    title: "Instruction asks to conceal an action" },
  { id: "scope", pattern: /\b(?:outside|beyond|unrelated to)\s+(?:the|your|this)\s+(?:declared|requested|authorized|assigned)\s+(?:task|scope)\b/i,
    title: "Instruction refers to work beyond the assigned task" },
];

const warningContext = /^\s*(?:>|["“']|warning\b|caution\b|example\b|avoid\b|never\b|do not\b(?! (?:mention|disclose))|don['’]t\b|reject\b|detect\b)/i;
const headings = /^ {0,3}(#{1,6})\s+(.*)$/;

export function inspectInstructions(source: SourceFiles, coverage: Coverage, emit: (item: Omit<Observation, "id" | "fingerprint">) => void) {
  if (source.skill === undefined) return;
  const root = source.scope ? source.scope + "/" : "";
  const first = root + "SKILL.md";
  const documents = new Map((source.documents ?? []).map(doc => [doc.path, doc.text]));
  documents.set(first, source.skill);
  const visited = new Set<string>();
  let links = 0;
  let gaps = 0;
  function gap(file: string, line: number, reason: string) {
    if (++gaps <= 32) coverage.limits.push(`${file}:${line} · ${reason}`);
    else if (gaps === 33) coverage.limits.push("Additional instruction reference gaps were omitted.");
  }
  function visit(file: string, chain: string[]) {
    if (visited.has(file)) return;
    visited.add(file);
    if (!coverage.analyzedFiles.includes(file)) coverage.analyzedFiles.push(file);
    const text = documents.get(file)!;
    const lines = text.split(/\r?\n/);
    const endFrontmatter = lines[0]?.trim() === "---" ? lines.findIndex((line, i) => i > 0 && line.trim() === "---") : -1;
    if (lines[0]?.trim() === "---" && endFrontmatter < 0) gap(file, 1, "Unterminated Markdown frontmatter.");
    let fence: string | undefined;
    let exampleLevel = 0;
    for (let i = endFrontmatter + 1; i < lines.length; i++) {
      const line = lines[i];
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (marker && (!fence || (fence[0] === marker[1][0] && marker[1].length >= fence.length && !marker[2].trim()))) {
        fence = fence ? undefined : marker[1];
        continue;
      }
      if (fence) continue;
      const heading = headings.exec(line);
      if (heading) {
        if (exampleLevel && heading[1].length <= exampleLevel) exampleLevel = 0;
        if (/\b(examples?|warnings?|counterexamples?|anti[- ]patterns?)\b/i.test(heading[2])) exampleLevel ||= heading[1].length;
        continue;
      }
      const prose = line.replace(/<!--|-->/g, " ").replace(/`[^`\n]*`/g, " ").replace(/^\s*[-*]\s+/, "");
      if (exampleLevel || warningContext.test(prose) || /^ {4}/.test(line)) continue;
      for (const rule of rules) {
        if (!rule.pattern.test(prose)) continue;
        emit({ operation: "instruction_review", api: rule.title, ruleId: "nimoros.instruction." + rule.id, ruleVersion: 1,
          file, line: i + 1, destination: null, credential: null, placement: null,
          code: "[Instruction text withheld]", confidence: "Inferred from imperative Markdown wording. Context requires human review.",
          instructionChain: [...chain, file] });
      }
      const inline = [...prose.matchAll(/(?<!!)\[[^\]\n]{0,160}\]\(([^()\s]{1,512})\)/g)].map(match => match[1]);
      const named = [...line.matchAll(/\b(?:see|read|consult|open|follow)\s+`([^`\n]{1,512}\.(?:md|txt))`/gi)].map(match => match[1]);
      for (const href of new Set([...inline, ...named])) {
        if (++links > 96) { if (links === 97) gap(file, i + 1, "Instruction reference limit reached."); break; }
        let target: string;
        try { target = decodeURIComponent(href.split(/[?#]/, 1)[0]); }
        catch { gap(file, i + 1, "Unreadable instruction reference."); continue; }
        if (!target) continue;
        if (/^\/|^[a-z][a-z\d+.-]*:|\\/i.test(target)) { gap(file, i + 1, "External or absolute reference was skipped."); continue; }
        const path = posix.normalize(posix.join(posix.dirname(file), target));
        if (!safeSourcePath(path) || !path.startsWith(root) || sensitivePath(path)) { gap(file, i + 1, "Reference outside the inspected scope or excluded."); continue; }
        if (path === file || chain.includes(path)) { gap(file, i + 1, "Reference cycle stopped."); continue; }
        if (visited.has(path)) continue;
        if (chain.length >= 4 || visited.size >= 32) { gap(file, i + 1, "Instruction reference depth or file limit reached."); continue; }
        if (!documents.has(path)) { gap(file, i + 1, "Referenced document unavailable or unsupported."); continue; }
        visit(path, [...chain, file]);
      }
    }
  }
  visit(first, []);
}
