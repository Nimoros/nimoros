import type { AccessOperation, Observation } from "../model";
import type { SourceFile } from "./source";
import { lexSource, type Token } from "./polyglot-lexer";

type FindingInput = Omit<Observation, "id" | "fingerprint">;
type Rule = { operation: AccessOperation; api: string; mode?: "open" | "go-open" | "request"; method?: string };
type Rules = Map<string, Rule>;
const rules = new Map<string, Rules>();
const generic = new Map<string, Rule>();
const canonical = (name: string) => name.replaceAll("::", ".").replaceAll("->", ".");

function register(languages: string, operation: AccessOperation, names: string, options: Pick<Rule, "mode" | "method"> = {}) {
  for (const language of languages.split(" ")) {
    let table = rules.get(language);
    if (!table) { table = new Map(); rules.set(language, table); }
    for (const api of names.split(" ")) {
      const rule = { operation, api, ...options };
      const name = canonical(api);
      table.set(name, rule);
      // Unqualified names such as open(), system() and read() change meaning across runtimes.
      if (name.includes(".")) generic.set(name, rule);
    }
  }
}

register("python", "environment_read", "os.getenv os.environ.get os.environ");
register("python", "filesystem_read", "open io.open", { mode: "open" });
register("python", "filesystem_read", "os.listdir os.scandir os.readlink os.stat");
register("python", "filesystem_write", "os.remove os.unlink os.rename os.replace os.mkdir os.makedirs shutil.copy shutil.copyfile shutil.move");
register("python", "process_execution", "os.system os.popen subprocess.run subprocess.call subprocess.Popen subprocess.check_call subprocess.check_output");
for (const verb of ["get", "post", "put", "patch", "delete", "head", "options"]) {
  register("python", "external_api", "requests." + verb + " httpx." + verb, { method: verb.toUpperCase() });
}
register("python", "external_api", "requests.request httpx.request", { mode: "request" });
register("python", "external_api", "urllib.request.urlopen");

register("go", "environment_read", "os.Getenv os.LookupEnv os.Environ");
register("go", "filesystem_read", "os.Open os.ReadFile os.ReadDir os.Readlink os.Stat ioutil.ReadFile ioutil.ReadDir");
register("go", "filesystem_read", "os.OpenFile", { mode: "go-open" });
register("go", "filesystem_write", "os.Create os.WriteFile os.Mkdir os.MkdirAll os.Remove os.RemoveAll os.Rename ioutil.WriteFile");
register("go", "external_api", "http.Get", { method: "GET" });
register("go", "external_api", "http.Head", { method: "HEAD" });
register("go", "external_api", "http.Post http.PostForm", { method: "POST" });
register("go", "external_api", "http.DefaultClient.Do");

register("rust", "environment_read", "std::env::var std::env::var_os std::env::vars env::var env::var_os env::vars");
register("rust", "filesystem_read", "std::fs::read std::fs::read_to_string std::fs::read_dir std::fs::File::open fs::read fs::read_to_string fs::read_dir fs::File::open tokio::fs::read tokio::fs::read_to_string tokio::fs::read_dir");
register("rust", "filesystem_write", "std::fs::write std::fs::File::create std::fs::create_dir_all std::fs::remove_file std::fs::rename fs::write fs::File::create fs::create_dir_all fs::remove_file fs::rename tokio::fs::write tokio::fs::remove_file");
register("rust", "external_api", "reqwest::get reqwest::blocking::get", { method: "GET" });

register("java kotlin scala groovy", "environment_read", "System.getenv java.lang.System.getenv");
for (const prefix of ["Files.", "java.nio.file.Files."]) {
  register("java kotlin scala groovy", "filesystem_read", ["readString", "readAllBytes", "readAllLines", "newBufferedReader", "newInputStream", "list", "lines", "walk"].map(n => prefix + n).join(" "));
  register("java kotlin scala groovy", "filesystem_write", ["write", "writeString", "newBufferedWriter", "newOutputStream", "createFile", "createDirectories", "delete", "copy", "move"].map(n => prefix + n).join(" "));
}
register("java kotlin scala groovy", "filesystem_read", "FileInputStream java.io.FileInputStream FileReader java.io.FileReader");
register("java kotlin scala groovy", "filesystem_write", "FileOutputStream java.io.FileOutputStream FileWriter java.io.FileWriter");

register("csharp", "environment_read", "Environment.GetEnvironmentVariable System.Environment.GetEnvironmentVariable");
register("csharp", "process_execution", "Process.Start System.Diagnostics.Process.Start");
for (const prefix of ["File.", "System.IO.File."]) {
  register("csharp", "filesystem_read", ["ReadAllText", "ReadAllBytes", "ReadAllLines", "OpenRead", "ReadAllTextAsync", "ReadAllBytesAsync"].map(n => prefix + n).join(" "));
  register("csharp", "filesystem_write", ["WriteAllText", "WriteAllBytes", "WriteAllLines", "OpenWrite", "AppendAllText", "Delete", "Copy", "Move", "WriteAllTextAsync"].map(n => prefix + n).join(" "));
}
register("ruby", "environment_read", "ENV ENV.fetch");
register("ruby", "filesystem_read", "File.read File.binread File.readlines Dir.entries Dir.glob");
register("ruby", "filesystem_read", "File.open", { mode: "open" });
register("ruby", "filesystem_write", "File.write File.binwrite File.delete File.rename Dir.mkdir");
register("ruby", "process_execution", "system Kernel.system Process.spawn Open3.capture2 Open3.capture3 IO.popen");
register("ruby", "external_api", "Net::HTTP.get Net::HTTP.get_response", { method: "GET" });
register("php", "environment_read", "getenv");
register("php", "filesystem_read", "file_get_contents file readfile scandir");
register("php", "filesystem_read", "fopen", { mode: "open" });
register("php", "filesystem_write", "file_put_contents unlink rename mkdir copy");
register("php", "process_execution", "exec shell_exec system passthru proc_open popen");
register("php", "external_api", "curl_exec");
register("c cpp", "environment_read", "getenv std::getenv");
register("c cpp", "filesystem_read", "fopen std::fopen", { mode: "open" });
register("c cpp", "filesystem_write", "remove rename unlink mkdir std::filesystem::remove std::filesystem::rename");
register("c cpp", "process_execution", "popen system std::system execvp execv execl posix_spawn");
register("swift", "environment_read", "ProcessInfo.processInfo.environment getenv");
register("swift", "filesystem_read", "FileManager.default.contents FileManager.default.contentsOfDirectory");
register("swift", "filesystem_write", "FileManager.default.createFile FileManager.default.removeItem FileManager.default.copyItem");
register("swift", "external_api", "URLSession.shared.data URLSession.shared.download URLSession.shared.upload");
register("lua", "environment_read", "os.getenv");
register("lua", "filesystem_read", "io.open", { mode: "open" });
register("lua", "process_execution", "os.execute io.popen");
register("lua", "filesystem_write", "os.remove os.rename");
register("r", "environment_read", "Sys.getenv");
register("r", "filesystem_read", "readLines readRDS read.csv");
register("r", "filesystem_write", "writeLines saveRDS write.csv file.remove");
register("r", "process_execution", "system system2");
register("julia", "environment_read", "ENV");
register("julia", "filesystem_read", "read readlines readdir");
register("julia", "filesystem_write", "write rm mv mkpath");
register("julia", "external_api", "HTTP.get", { method: "GET" });
register("julia", "external_api", "HTTP.post", { method: "POST" });
register("elixir", "environment_read", "System.get_env System.fetch_env");
register("elixir", "filesystem_read", "File.read File.ls");
register("elixir", "filesystem_write", "File.write File.rm File.mkdir");
register("elixir", "process_execution", "System.cmd");
register("dart", "environment_read", "Platform.environment");
register("dart", "process_execution", "Process.run Process.start Process.runSync");
register("dart", "external_api", "http.get", { method: "GET" });
register("dart", "external_api", "http.post", { method: "POST" });

export function hasLanguageRules(language: string) {
  return rules.has(language) || language === "shell" || language === "powershell";
}

const separators = new Set([".", "::", "->", "?.", "&."]);
type Span = { start: number; end: number };
type Part = { name: string; index: number; call?: number };

function callParts(tokens: Token[], last: number) {
  const parts: Part[] = [{ name: tokens[last].value, index: last }];
  let i = last;
  while (parts.length < 14 && separators.has(tokens[i - 1]?.value)) {
    i -= 2;
    let call: number | undefined;
    if (tokens[i]?.value === ")" && tokens[i].pair !== undefined) {
      call = tokens[i].pair;
      i = call! - 1;
    }
    if (tokens[i]?.kind !== "word") break;
    parts.unshift({ name: tokens[i].value, index: i, call });
  }
  return parts;
}

// Jump over nested expressions; never take a URL from a header, payload, or fallback argument.
function argumentsOf(tokens: Token[], open: number): Span[] {
  const close = tokens[open].pair;
  if (close === undefined) return [];
  const args: Span[] = [];
  let start = open + 1;
  for (let i = start, steps = 0; i < close; i++) {
    if (++steps > 512 || args.length >= 32) return args;
    if (tokens[i].value === "," && tokens[i].kind === "symbol") {
      args.push({ start, end: i }); start = i + 1;
    } else if (tokens[i].pair !== undefined && tokens[i].pair! > i) i = tokens[i].pair!;
  }
  if (start < close) args.push({ start, end: close });
  return args;
}

function literal(tokens: Token[], arg?: Span) {
  if (arg && arg.end === arg.start + 1 && tokens[arg.start].kind === "literal" && tokens[arg.start].constant) {
    return tokens[arg.start].value;
  }
}
function named(tokens: Token[], args: Span[], name: string) {
  const arg = args.find(a => tokens[a.start].value === name && tokens[a.start + 1]?.value === "=");
  return arg && { start: arg.start + 2, end: arg.end };
}
function origin(value?: string) {
  if (!value || !/^https?:\/\//i.test(value) || /[\s\\{}`]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password || url.origin.length > 512 ? null : url.origin;
  } catch { return null; }
}

function wrappedURL(tokens: Token[], arg?: Span): string | undefined {
  const plain = literal(tokens, arg);
  if (plain !== undefined || !arg) return plain;
  const open = tokens[arg.end - 1]?.pair;
  if (open === undefined || tokens[open].value !== "(") return;
  const name = tokens.slice(arg.start, Math.min(open, arg.start + 5)).map(t => t.value).join("");
  if (open - arg.start > 4 || !["URI", "URI.create", "Uri.parse", "URL", "newURL"].includes(name)) return;
  const args = argumentsOf(tokens, open);
  return args.length === 1 ? literal(tokens, args[0]) : undefined;
}

function builderRule(language: string, parts: Part[]): { rule: Rule; argumentsAt?: number } | undefined {
  const tail = parts.at(-1)!.name;
  const calls = parts.filter(part => part.call !== undefined);
  const head = parts.map(part => part.name).join(".");
  if (["java", "kotlin", "scala", "groovy"].includes(language)) {
    if ((head === "ProcessBuilder.start" || head === "java.lang.ProcessBuilder.start") && calls.length) {
      return { rule: { api: "ProcessBuilder.start", operation: "process_execution" } };
    }
    if (/^(java\.lang\.)?Runtime\.getRuntime\.exec$/.test(head) && calls.length) {
      return { rule: { api: "Runtime.exec", operation: "process_execution" } };
    }
    const url = calls.find(part => part.name === "URL");
    if (url && (tail === "openStream" || tail === "getInputStream")) {
      return { rule: { api: "URL." + tail, operation: "external_api" }, argumentsAt: url.call };
    }
    if (/^(java\.net\.http\.)?HttpClient\.(newHttpClient\.)?send(Async)?$/.test(head)) {
      return { rule: { api: "HttpClient." + tail, operation: "external_api" } };
    }
  }
  if (language === "go" && /^exec\.Command(Context)?\.(Run|Start|Output|CombinedOutput)$/.test(head) && calls.length) {
    return { rule: { api: "exec.Command." + tail, operation: "process_execution" } };
  }
  if (language === "rust" && /^(std\.process\.|process\.)?Command\.new\./.test(head) && ["spawn", "status", "output"].includes(tail)) {
    return { rule: { api: "Command::new." + tail, operation: "process_execution" } };
  }
  if (language === "rust" && /^reqwest\.(blocking\.)?Client\.new\./.test(head) && tail === "send") {
    const verb = calls.find(part => ["get", "post", "put", "patch", "delete", "head"].includes(part.name));
    if (verb) return { rule: { api: "reqwest::Client." + verb.name, operation: "external_api", method: verb.name.toUpperCase() }, argumentsAt: verb.call };
  }
  if (language === "python" && /^(pathlib\.)?Path\./.test(head) && calls.some(part => part.name === "Path")) {
    if (["read_bytes", "read_text", "iterdir"].includes(tail)) return { rule: { api: "Path." + tail, operation: "filesystem_read" } };
    if (["write_bytes", "write_text", "mkdir", "unlink", "rename"].includes(tail)) return { rule: { api: "Path." + tail, operation: "filesystem_write" } };
  }
}

const approvedVerb = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/;
const credentialKey = /(?:^|_)(?:API_?KEY|TOKEN|SECRET|AUTH|PASSWORD|PASSWD|CREDENTIAL|PRIVATE_?KEY|ACCESS_?KEY|BEARER|SESSION)(?:_|$)/i;

function evidence(tokens: Token[], start: number, end: number, api: string) {
  const known = new Set(canonical(api).split("."));
  let code = "";
  for (let i = start; i <= end && code.length < 180; i++) {
    const token = tokens[i];
    if (token.kind === "word") code += known.has(token.value) ? token.value : "[binding]";
    else if ((token.value === "(" || token.value === "[") && token.pair !== undefined && token.pair <= end) {
      code += token.value + (token.pair === i + 1 ? "" : "…") + tokens[token.pair].value;
      i = token.pair;
    } else if (separators.has(token.value)) code += token.value;
  }
  return code;
}

function pythonImports(tokens: Token[]) {
  const aliases = new Map<string, string>();
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].kind !== "word" || !["from", "import"].includes(tokens[i].value)) continue;
    const from = tokens[i].value === "from";
    let next = i + 1;
    if (tokens[next]?.kind !== "word") continue;
    let name = tokens[next++].value;
    while (tokens[next]?.value === "." && tokens[next + 1]?.kind === "word") {
      name += "." + tokens[next + 1].value; next += 2;
    }
    if (from) {
      if (tokens[next]?.value !== "import" || tokens[next + 1]?.kind !== "word") continue;
      name += "." + tokens[next + 1].value; next += 2;
    }
    const alias = tokens[next]?.value === "as" ? tokens[next + 1]?.value : from ? name.split(".").at(-1) : undefined;
    if (alias) aliases.set(alias, name);
  }
  return aliases;
}

function shellCall(tokens: Token[], index: number, text: string, language: string) {
  const token = tokens[index];
  const prev = tokens[index - 1];
  if (prev && prev.endLine === token.line && ![";", "|", "||", "&&", "(", "then", "do"].includes(prev.value)) return;
  const name = language === "powershell" ? token.value.toLowerCase() : token.value;
  const http = ["curl", "wget", "invoke-webrequest", "invoke-restmethod"].includes(name);
  const op: AccessOperation | undefined = http ? "external_api"
    : ["cat", "head", "tail", "get-content", "get-childitem"].includes(name) ? "filesystem_read"
    : ["rm", "cp", "mv", "mkdir", "touch", "set-content", "add-content", "remove-item", "copy-item"].includes(name) ? "filesystem_write"
    : ["exec", "start-process"].includes(name) ? "process_execution"
    : name === "printenv" ? "environment_read" : undefined;
  if (!op) return;
  const words: { value?: string; literal: boolean }[] = [];
  let end = token.end;
  for (let i = index + 1; i < tokens.length && tokens[i].line === token.line && i < index + 140; i++) {
    const item = tokens[i];
    if (item.kind === "symbol" && [";", "&&", "||", "|", ">", ">>", "<"].includes(item.value)) break;
    if (item.start > end || !words.length) words.push({ value: "", literal: true });
    const word = words[words.length - 1];
    const part = item.kind === "literal" ? item.value : text.slice(item.start, item.end);
    word.value += part;
    if (item.kind === "literal" ? !item.constant : /[$`\\*?{}]/.test(part)) word.literal = false;
    end = item.end;
  }
  let destination: string | null = null;
  let method: string | undefined;
  if (http) {
    // A flag may consume the next argument (e.g. a header or an upload). Only
    // resolve a positional URL when the option grammar is known and unambiguous.
    let unknown = false;
    const urls: (string | undefined)[] = [];
    for (let i = 0; i < words.length; i++) {
      const raw = words[i].value ?? "";
      const option = language === "powershell" ? raw.toLowerCase() : raw;
      if (["-X", "--request", "-method"].includes(option)) {
        const verb = words[++i];
        if (verb?.literal && approvedVerb.test(verb.value?.toUpperCase() ?? "")) method = verb.value!.toUpperCase();
      } else if (["--url", "-uri"].includes(option)) {
        const url = words[++i];
        urls.push(url?.literal ? url.value : undefined);
      } else if (["-H", "--header", "-d", "--data", "--data-raw", "-o", "--output", "-O", "-body", "-headers", "-outfile"].includes(option)) {
        i++;
      } else if (/^-[sSfLq]+$/.test(option) || ["--silent", "--fail", "--location", "--quiet", "-usebasicparsing"].includes(option)) {
        continue;
      } else if (option.startsWith("-")) unknown = true;
      else urls.push(words[i].literal ? raw : undefined);
    }
    if (!unknown && urls.length === 1) destination = origin(urls[0]);
  }
  return { op, api: token.value, destination, method, key: name === "printenv" && words.length === 1 ? words[0].value : undefined };
}

export function scanPolyglot(file: SourceFile, language: string, emit: (observation: FindingInput) => void) {
  const tokens = lexSource(file.text, language);
  const table = rules.get(language) ?? generic;
  const aliases = language === "python" ? pythonImports(tokens) : new Map<string, string>();
  const path = file.origin ?? file.path;
  const offset = file.lineOffset ?? 0;
  const commandLanguage = language === "shell" || language === "powershell";
  const typedClients = new Set<string>();

  function record(operation: AccessOperation, api: string, start: number, end: number, destination: string | null, method?: string, key?: string) {
    const line = tokens[start].line + offset;
    const endLine = tokens[end].endLine + offset;
    const credential = key && /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key) && credentialKey.test(key) ? key : undefined;
    emit({
      operation, api, file: path, line, endLine, destination, credential: null, placement: null,
      ...(method ? { method } : {}),
      ...(credential ? { credentialSource: { provider: "environment", reference: credential, file: path, line, endLine } } : {}),
      // Retain the recognized API, never raw arguments, source literals, commands or URL paths.
      code: commandLanguage ? api + (api === "$env" ? ":[reference]" : " …") : evidence(tokens, start, end, api),
      confidence: "Recognized API spelling in source. Arguments and runtime bindings may vary.",
    });
  }

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind !== "word") continue;
    if (commandLanguage) {
      if (language === "powershell" && token.value.toLowerCase() === "env" && tokens[i - 1]?.value === "$" &&
          tokens[i + 1]?.value === ":" && tokens[i + 2]?.kind === "word" && tokens[i + 3]?.value !== "=") {
        record("environment_read", "$env", i, i + 2, null, undefined, tokens[i + 2].value);
      } else {
        const call = shellCall(tokens, i, file.text, language);
        if (call) record(call.op, call.api, i, i, call.destination, call.method, call.key);
      }
      continue;
    }

    if (["java", "kotlin", "csharp"].includes(language)) {
      if (token.value === "HttpClient" && tokens[i + 1]?.kind === "word" && tokens[i + 2]?.value === "=") typedClients.add(tokens[i + 1].value);
      if (tokens[i + 1]?.value === "=" && (tokens[i + 2]?.value === "HttpClient" || (tokens[i + 2]?.value === "new" && tokens[i + 3]?.value === "HttpClient"))) {
        typedClients.add(token.value);
      }
    }
    const open = i + 1;
    const delimiter = tokens[open];
    if (delimiter?.kind !== "symbol" || !["(", "["].includes(delimiter.value) || delimiter.pair === undefined) continue;
    if (tokens[i - 1]?.kind === "word" && ["def", "fn", "func", "function", "class"].includes(tokens[i - 1].value)) continue;
    const parts = callParts(tokens, i);
    const names = parts.map(part => part.name);
    names[0] = aliases.get(names[0]) ?? names[0];
    const name = names.join(".");
    const built = builderRule(language, parts);
    let rule = built?.rule ?? table.get(name);
    if (!rule && parts.length === 2 && typedClients.has(parts[0].name)) {
      if (language === "csharp" && /^(Get|Post|Put|Delete|Patch)(Async|StringAsync|ByteArrayAsync|StreamAsync)$/.test(token.value)) {
        rule = { operation: "external_api", api: "HttpClient." + token.value, method: token.value.match(/^[A-Z][a-z]+/)![0].toUpperCase() };
      } else if (["send", "sendAsync"].includes(token.value)) rule = { operation: "external_api", api: "HttpClient." + token.value };
    }
    if (!rule) continue;
    if (delimiter.value === "[") {
      if (rule.operation !== "environment_read" || tokens[delimiter.pair + 1]?.value === "=") continue;
    } else if (["ENV", "os.environ", "Platform.environment", "ProcessInfo.processInfo.environment"].includes(name)) continue;
    const args = argumentsOf(tokens, built?.argumentsAt ?? open);
    let operation = rule.operation;
    let method = rule.method;
    let destination: string | null = null;
    if (rule.mode === "open") {
      const second = args[1];
      const positional = language === "python" && second && tokens[second.start + 1]?.value === "=" ? undefined : second;
      const modeArg = named(tokens, args, "mode") ?? positional;
      const mode = literal(tokens, modeArg);
      if (modeArg && mode === undefined) continue;
      if (!modeArg && ["c", "cpp", "php"].includes(language)) continue;
      if (mode !== undefined) {
        // fopen implementations may append an encoding after a comma.
        const access = mode.split(",", 1)[0];
        if (!/^[arwxc][btx+e]*$/.test(access)) continue;
        if (/^[awxc]|\+/.test(access)) operation = "filesystem_write";
      }
    } else if (rule.mode === "go-open") {
      const flag = args[1];
      if (!flag || flag.end - flag.start > 30) continue;
      const flags = tokens.slice(flag.start, flag.end).map(t => t.value).join("");
      if (!/^(?:os\.O_[A-Z]+)(?:\|os\.O_[A-Z]+)*$/.test(flags)) continue;
      if (/O_(WRONLY|RDWR|APPEND|CREATE|TRUNC)/.test(flags)) operation = "filesystem_write";
    }
    if (operation === "external_api") {
      const verbArg = rule.mode === "request" ? literal(tokens, named(tokens, args, "method") ?? args[0])?.toUpperCase() : undefined;
      if (verbArg && approvedVerb.test(verbArg)) method = verbArg;
      if (!["curl_exec", "http.DefaultClient.Do", "HttpClient.send", "HttpClient.sendAsync"].includes(rule.api)) {
        const urlArg = named(tokens, args, "url") ?? args[rule.mode === "request" ? 1 : 0];
        destination = origin(wrappedURL(tokens, urlArg));
      }
    }
    if (language === "php" && ["fopen", "file_get_contents", "file", "readfile"].includes(rule.api) && args[0]) {
      const arg = args[0];
      const first = tokens[arg.start];
      if (first.kind === "literal" && (arg.end === arg.start + 1 || tokens[arg.start + 1].value === ".")) {
        const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(first.value)?.[1].toLowerCase();
        if (scheme === "http" || scheme === "https") {
          operation = "external_api";
          destination = origin(literal(tokens, arg));
        } else if (scheme && scheme !== "file") continue;
      }
    }
    const key = operation === "environment_read" ? literal(tokens, args[0]) : undefined;
    record(operation, rule.api, parts[0].index, delimiter.pair, destination, method, key);
  }
}
