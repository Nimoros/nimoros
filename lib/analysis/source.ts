export type SourceFile = { path: string; text: string; language?: string; origin?: string; lineOffset?: number };

export interface SourceFiles {
  files: SourceFile[];
  unsupportedFiles: string[];
  limits: string[];
  manifest?: string;
  skill?: string;
  documents?: SourceFile[];
  packageMetadata?: string;
  scope?: string;
  excludedFiles?: string[];
}

export const sourceLimit = 150 * 1024;
export const totalSourceLimit = 10 * 1024 * 1024;
export const fileLimit = 220;
export const listLimit = 300;
export const manifestName = "flowmead.json";
export const documentLimit = 48;
export const manifestLimit = 24 * 1024;

// Canonical identifiers are shared by file intake, Markdown fences and the access rules.
const languages: Record<string, [label: string, extensions: string, aliases?: string]> = {
  javascript: ["JavaScript", "js jsx mjs cjs", "node nodejs"],
  typescript: ["TypeScript", "ts tsx mts cts", "deno ts-node"],
  python: ["Python", "py pyw pyi", "python3 python2"],
  java: ["Java", "java"], rust: ["Rust", "rs"], go: ["Go", "go", "golang"],
  c: ["C", "c h"], cpp: ["C++", "cpp cxx cc c++ hpp hxx hh ipp tpp", "c++"],
  csharp: ["C#", "cs csx", "c# dotnet"], kotlin: ["Kotlin", "kt kts"],
  swift: ["Swift", "swift"], objc: ["Objective-C", "m mm", "objective-c objective-c++"],
  ruby: ["Ruby", "rb rake gemspec"], php: ["PHP", "php php3 php4 php5 phtml"],
  shell: ["Shell", "sh bash zsh ksh", "dash ash shellscript"],
  powershell: ["PowerShell", "ps1 psm1", "pwsh"],
  lua: ["Lua", "lua"], perl: ["Perl", "pl pm t"], scala: ["Scala", "scala sc"],
  dart: ["Dart", "dart"], groovy: ["Groovy", "groovy gvy gradle"], r: ["R", "r", "rscript"],
  julia: ["Julia", "jl"], elixir: ["Elixir", "ex exs"], erlang: ["Erlang", "erl hrl", "escript"],
  haskell: ["Haskell", "hs", "runhaskell runghc"], ocaml: ["OCaml", "ml mli"],
  fsharp: ["F#", "fs fsx fsi", "f#"], clojure: ["Clojure", "clj cljc cljs"],
  lisp: ["Lisp", "lisp lsp cl", "common-lisp sbcl"], scheme: ["Scheme", "scm ss"],
  racket: ["Racket", "rkt"], nim: ["Nim", "nim nims"], zig: ["Zig", "zig"],
  sol: ["Solidity", "sol", "solidity"], vyper: ["Vyper", "vy"],
  d: ["D", "d"], fortran: ["Fortran", "f f90 f95 f03 f08 for"],
  ada: ["Ada", "adb ads"], pascal: ["Pascal", "pas pp"], cobol: ["COBOL", "cob cbl"],
  vb: ["Visual Basic", "vb vbs", "vbnet"], crystal: ["Crystal", "cr"], elm: ["Elm", "elm"],
  tcl: ["Tcl", "tcl", "tclsh wish"], awk: ["AWK", "awk", "gawk mawk"],
  fish: ["Fish", "fish"], sql: ["SQL", "sql"], assembly: ["Assembly", "asm s", "nasm"],
  haxe: ["Haxe", "hx"], v: ["V", "v"], mojo: ["Mojo", "mojo"], gleam: ["Gleam", "gleam"],
};

const extensions = new Map<string, string>();
const fenceTags = new Map<string, { language: string; extension: string }>();
for (const [language, [, suffixes, aliases]] of Object.entries(languages)) {
  const suffixList = suffixes.split(" ");
  for (const extension of suffixList) {
    extensions.set(extension, language);
    fenceTags.set(extension, { language, extension });
  }
  for (const tag of [language, ...(aliases?.split(" ") ?? [])]) {
    fenceTags.set(tag, { language, extension: suffixList[0] });
  }
}
const namedSources = new Map([["Rakefile", "ruby"], ["Gemfile", "ruby"], ["Vagrantfile", "ruby"], ["Jenkinsfile", "groovy"]]);
export const otherSource = /\.(?:wasm|vue|svelte)$/i;
export const ignoredDirectories = new Set([
  "node_modules", ".git", "vendor", "dist", "build", "coverage", ".next", "target", "obj", "Pods", ".build",
  "venv", ".venv", "__pycache__", ".tox", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".gradle", "_build",
  ".ssh", ".gnupg", ".aws", ".azure", ".kube",
]);

export function languageName(language: string) {
  return Object.hasOwn(languages, language) ? languages[language][0] : language === "generic" ? "Other source" : language.charAt(0).toUpperCase() + language.slice(1);
}

export function sourceLanguage(path: string) {
  const name = path.split("/").at(-1) ?? "";
  const suffix = /\.([^.]+)$/.exec(name)?.[1];
  return suffix ? extensions.get(suffix.toLowerCase()) : namedSources.get(name);
}

// Unfamiliar filenames must have a recognized interpreter or recognizable code structure.
// Skip documentation and common asset formats before considering a content probe.
const nonCodeSuffix = /\.(?:md|mdx|rst|adoc|txt|log|csv|tsv|lock|sum|json\d*|jsonl|ya?ml|toml|ini|cfg|conf|config|env|xml|html?|css|scss|less|svg|png|jpe?g|gif|webp|avif|ico|mp[34]|wav|mov|woff2?|ttf|otf|pdf|o|obj|a|so|dll|exe|bin|class|jar|pyc|zip|gz|tgz|xz|bz2|7z|map|snap|dat|pem|der|crt|key)$/i;
const docName = /^(?:README|LICEN[CS]E|COPYING|CHANGELOG|NOTICE|AUTHORS|CONTRIBUTING|TODO)(?:[-.].*)?$/i;

export function sourceKind(path: string) {
  if (path === manifestName) return "manifest";
  if (path === "SKILL.md") return "skill";
  if (path === "package.json") return "packageMetadata";
  if (/\.(?:md|txt)$/i.test(path)) return "document";
  if (sourceLanguage(path)) return "code";
  const name = path.split("/").at(-1) ?? "";
  if (name.startsWith(".") || docName.test(name) || otherSource.test(name) || nonCodeSuffix.test(name)) return;
  if (/(?:^|\/)(?:docs?|assets?|images?|fonts?|media)\//i.test(path)) return;
  if (/^[\w-]+$/.test(name) || /\.[a-z][a-z\d]{0,11}$/i.test(name)) return "probe";
}

export function isCodeKind(kind: ReturnType<typeof sourceKind>): kind is "code" | "probe" {
  return kind === "code" || kind === "probe";
}

function interpreter(text: string) {
  const match = /^#![ \t]*(?:[^ \t\r\n]*\/)?([\w.+-]+)(?:[ \t]+([^\r\n]*))?/.exec(text.slice(0, 512));
  if (!match) return;
  const command = match[1] === "env"
    ? /^(?:-S\s+)?(?:[^\s]*\/)?([\w.+-]+)/.exec(match[2] ?? "")?.[1]
    : match[1];
  if (!command) return;
  const normalized = command.toLowerCase().replace(/^(python|ruby|perl)\d+(?:\.\d+)*$/, "$1");
  return fenceTags.get(normalized)?.language;
}

export const sourceProbeBytes = 4096;

function looksLikeCode(text: string) {
  return /(?:^|\n)[ \t]*(?:(?:pub(?:lic)?|private|export|async|static)\s+)*(?:(?:def|fn|func|function|sub)\s+[\w$]+\s*\([^()\n]*\)[^\n]{0,50}[:{]|(?:class|interface|struct|trait)\s+\w+[^\n]{0,60}[:{])/.test(text.slice(0, sourceProbeBytes));
}

export function inferredLanguage(path: string, text: string) {
  return interpreter(text) ?? (/\.[^/]+$/.test(path) && looksLikeCode(text) ? "generic" : undefined);
}

const nonCodeTags = new Set(("text txt plain plaintext prose doc docs documentation output stdout stderr console terminal shell-session repl log logs trace diff patch " +
  "json jsonc json5 jsonl yaml yml toml xml html css markdown md csv ini config env dotenv http graphql mermaid " +
  "latex pseudocode example sample code binary base64 make makefile dockerfile").split(" "));

export function fenceFormat(tag: string, text: string) {
  const name = tag.toLowerCase();
  const known = fenceTags.get(name);
  if (known) return known;
  if (!/^[a-z][\w+.-]{0,31}$/.test(name) || nonCodeTags.has(name)) return;
  // A tagged example can consist solely of a qualified call, without any declaration.
  const callStatement = /^[ \t]*(?:[A-Za-z_$][\w$]*(?:\.|::|->))+[A-Za-z_$][\w$]*[ \t]*\([^\r\n]*\)[ \t]*;?[ \t]*$/m;
  if (looksLikeCode(text) || callStatement.test(text.slice(0, sourceProbeBytes))) {
    return { language: "generic", extension: "source" };
  }
}

export function decodeSource(bytes: Uint8Array) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/u.test(text)) throw new Error("Binary file");
  return text;
}

export function safeSourcePath(path: string) {
  return path.length > 0 && path.length <= 512 && !/[\u0000-\u001f\u007f\\]/.test(path) &&
    path.split("/").every(part => part && part !== "." && part !== "..");
}

export function sensitivePath(path: string) {
  const name = path.split("/").at(-1) ?? "";
  return /^\.env(?:\.|$)|^(?:keystore|wallet)(?:[-_.].*)?\.json$|^(?:id_(?:rsa|dsa|ecdsa|ed25519)|\.netrc|\.npmrc|\.pypirc|\.git-credentials|credentials)$|\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(name);
}
