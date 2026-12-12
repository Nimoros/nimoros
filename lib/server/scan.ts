import { inspectInstructions } from "../analysis/instructions";
import ts from "typescript";
import { createHash } from "node:crypto";
import { fencedSource, readSkillMetadata } from "../analysis/metadata";
import { languageName, sourceLanguage, type SourceFile, type SourceFiles } from "../analysis/source";
import { hasLanguageRules, scanPolyglot } from "../analysis/polyglot";
import type { AccessOperation, Coverage, CredentialSource, Observation, Placement } from "../model";

export { inspectionEngine, inspectionRuleset } from "../analysis/report";
const limit = 450;
const clients = new Set(["axios", "ky", "got", "node-fetch", "undici", "http", "https", "node:http", "node:https"]);
const requestMethods = new Set(["fetch", "request", "get", "post", "put", "patch", "delete", "head", "options"]);
const verbs = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const processMethods = new Set(["exec", "execSync", "execFile", "execFileSync", "spawn", "spawnSync", "fork"]);
const fileReads = new Set(["readFile", "readFileSync", "readdir", "readdirSync", "createReadStream", "readlink", "readlinkSync"]);
const fileWrites = new Set(["writeFile", "writeFileSync", "appendFile", "appendFileSync", "mkdir", "mkdirSync", "rm", "rmSync",
  "rmdir", "rmdirSync", "unlink", "unlinkSync", "rename", "renameSync", "copyFile", "copyFileSync", "createWriteStream"]);
const walletMethods = new Map<string, AccessOperation>([
  ["sendTransaction", "transaction"], ["sendRawTransaction", "transaction"], ["signAndSendTransaction", "transaction"],
  ["sendAndConfirmTransaction", "transaction"], ["writeContract", "contract_write"], ["signTransaction", "transaction"],
  ["signAllTransactions", "transaction"], ["signMessage", "signature"], ["signTypedData", "signature"],
  ["requestAccounts", "wallet_access"], ["getAddresses", "wallet_access"], ["readContract", "contract_read"],
  ["simulateContract", "contract_read"], ["getBalance", "contract_read"], ["getAccountInfo", "contract_read"],
  ["eth_requestAccounts", "wallet_access"], ["eth_accounts", "wallet_access"], ["wallet_requestPermissions", "wallet_access"],
  ["eth_sendTransaction", "transaction"], ["eth_sendRawTransaction", "transaction"], ["eth_signTransaction", "transaction"],
  ["personal_sign", "signature"], ["eth_sign", "signature"], ["eth_signTypedData", "signature"], ["eth_signTypedData_v4", "signature"],
  ["eth_call", "contract_read"], ["eth_getBalance", "contract_read"],
]);
const walletLibraries = new Set(["ethers", "viem", "web3", "@solana/web3.js", "@solana/kit"]);
const initializers = new Set(["createPublicClient", "createWalletClient", "JsonRpcProvider", "BrowserProvider", "Wallet", "Connection"]);
const messaging = new Set(["@slack/web-api", "@slack/bolt", "nodemailer", "discord.js"]);
const messageMethods = new Set(["sendMail", "postMessage", "postEphemeral", "send"]);
const credentialName = /(?:^|_)(?:API_?KEY|TOKEN|SECRET|AUTH|PASSWORD|PASSWD|CREDENTIAL|PRIVATE_?KEY|ACCESS_?KEY|BEARER|SESSION)(?:_|$)/i;

type Expression = ts.Expression | undefined;
type Call = ts.CallExpression | ts.NewExpression;
type Binding = { module: string; member?: string };
type RequestCall = { api: string; member: string; module?: string };
type OperationDetails = Omit<Observation, "id" | "file" | "line" | "code">;

function globalName(node: ts.Expression, checker: ts.TypeChecker, ...names: string[]) {
  return ts.isIdentifier(node) && names.includes(node.text) && !checker.getSymbolAtLocation(node)?.declarations?.length;
}

function identifierDeclaration(identifier: ts.Identifier, checker: ts.TypeChecker) {
  const symbol = ts.isShorthandPropertyAssignment(identifier.parent)
    ? checker.getShorthandAssignmentValueSymbol(identifier.parent)
    : checker.getSymbolAtLocation(identifier);
  return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
}

function localAssignment(identifier: ts.Identifier, declaration: ts.VariableDeclaration, checker: ts.TypeChecker) {
  const statement = declaration.parent.parent;
  const block = statement.parent;
  if (!ts.isBlock(block) && !ts.isSourceFile(block)) return undefined;
  let use: ts.Node = identifier;
  while (use.parent && use.parent !== block && !ts.isFunctionLike(use.parent) && !ts.isBlock(use.parent)) use = use.parent;
  if (use.parent !== block) return undefined;
  const start = block.statements.findIndex(item => item === statement);
  const end = block.statements.findIndex(item => item === use);
  if (start < 0 || end <= start || end - start > 40) return undefined;
  let value = declaration.initializer;
  for (const entry of block.statements.slice(start + 1, end)) {
    if (ts.isExpressionStatement(entry) && ts.isBinaryExpression(entry.expression) &&
      entry.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(entry.expression.left) &&
      identifierDeclaration(entry.expression.left, checker) === declaration) {
      value = entry.expression.right;
      continue;
    }
    let changes = false;
    function check(node: ts.Node) {
      if (changes || ts.isFunctionLike(node)) return;
      if (ts.isIdentifier(node) && identifierDeclaration(node, checker) === declaration) { changes = true; return; }
      ts.forEachChild(node, check);
    }
    check(entry);
    if (changes) value = undefined;
  }
  return value;
}

function resolve(expression: Expression, checker: ts.TypeChecker, depth = 0): Expression {
  if (!expression || depth >= 8) return expression;
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) ||
    ts.isNonNullExpression(expression) || ts.isSatisfiesExpression(expression)) {
    return resolve(expression.expression, checker, depth + 1);
  }
  if (ts.isIdentifier(expression)) {
    const declaration = identifierDeclaration(expression, checker);
    if (declaration && ts.isVariableDeclaration(declaration) && ts.isVariableDeclarationList(declaration.parent)) {
      const value = declaration.parent.flags & ts.NodeFlags.Const ? declaration.initializer : localAssignment(expression, declaration, checker);
      if (value) return resolve(value, checker, depth + 1);
    }
  }
  if (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression)) {
    const receiver = resolve(expression.expression, checker, depth + 1);
    const name = ts.isPropertyAccessExpression(expression) ? expression.name.text
      : ts.isStringLiteral(expression.argumentExpression) ? expression.argumentExpression.text : undefined;
    if (receiver && name && ts.isObjectLiteralExpression(receiver)) {
      const field = objectValue(receiver, name, false);
      if (field) return resolve(field, checker, depth + 1);
    }
  }
  return expression;
}

function staticText(expression: Expression, checker: ts.TypeChecker, depth = 0): string | undefined {
  if (depth >= 6) return undefined;
  const node = resolve(expression, checker);
  if (!node) return undefined;
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticText(node.left, checker, depth + 1);
    const right = staticText(node.right, checker, depth + 1);
    if (left !== undefined && right !== undefined) return left + right;
  }
  return undefined;
}

function webURL(value: string, base?: string): URL | undefined {
  try {
    const url = new URL(value, base);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password && url.origin.length <= 512) return url;
  } catch { /* A runtime-dependent or malformed destination remains unresolved. */ }
}

function addressOf(expression: Expression, checker: ts.TypeChecker, base?: string) {
  const node = resolve(expression, checker);
  if (!node) return undefined;
  const text = staticText(node, checker);
  if (text !== undefined) return webURL(text, base);
  if (ts.isTemplateExpression(node) && /^https?:\/\/[^/?#]+[/?#]/i.test(node.head.text)) {
    return webURL(node.head.text);
  }
  if (ts.isNewExpression(node) && globalName(node.expression, checker, "URL")) {
    const target = staticText(node.arguments?.[0], checker);
    if (target !== undefined) return webURL(target, staticText(node.arguments?.[1], checker) ?? base);
  }
}

function requireBinding(expression: Expression, checker: ts.TypeChecker) {
  if (expression && ts.isCallExpression(expression) && globalName(expression.expression, checker, "require") &&
    expression.arguments[0] && ts.isStringLiteral(expression.arguments[0])) return expression.arguments[0].text;
}

function clientBinding(expression: ts.Expression, checker: ts.TypeChecker, depth = 0): Binding | undefined {
  if (depth >= 6) return undefined;
  const required = requireBinding(expression, checker);
  if (required) return { module: required };
  if (ts.isPropertyAccessExpression(expression) && expression.name.text === "promises") {
    const binding = clientBinding(expression.expression, checker, depth + 1);
    if (binding?.module === "fs" || binding?.module === "node:fs") return { module: binding.module + "/promises" };
  }
  if (ts.isPropertyAccessExpression(expression) && expression.name.text === "chat") {
    const binding = clientBinding(expression.expression, checker, depth + 1);
    if (binding && messaging.has(binding.module)) return { module: binding.module };
  }
  if (!ts.isIdentifier(expression)) return undefined;
  const declaration = identifierDeclaration(expression, checker);
  if (!declaration) return undefined;
  if (ts.isVariableDeclaration(declaration)) {
    const packageName = requireBinding(declaration.initializer, checker);
    if (packageName) return { module: packageName };
    const initializer = declaration.initializer;
    if (initializer && (ts.isCallExpression(initializer) || ts.isNewExpression(initializer))) {
      const binding = boundCall(initializer.expression, checker, depth + 1);
      if (binding?.member && ((binding.module === "axios" && binding.member === "create") ||
        (messaging.has(binding.module) && ["createTransport", "WebClient", "Client", "App"].includes(binding.member)) ||
        (walletLibraries.has(binding.module) && initializers.has(binding.member)))) return { module: binding.module };
    }
  }
  if (ts.isBindingElement(declaration) && ts.isVariableDeclaration(declaration.parent.parent)) {
    const packageName = requireBinding(declaration.parent.parent.initializer, checker);
    const name = declaration.propertyName ?? declaration.name;
    if (packageName && (ts.isIdentifier(name) || ts.isStringLiteral(name))) return { module: packageName, member: name.text };
  }
  if (!ts.isImportClause(declaration) && !ts.isNamespaceImport(declaration) && !ts.isImportSpecifier(declaration)) return undefined;
  let parent: ts.Node = declaration.parent;
  while (!ts.isImportDeclaration(parent) && !ts.isSourceFile(parent)) parent = parent.parent;
  if (!ts.isImportDeclaration(parent) || !ts.isStringLiteral(parent.moduleSpecifier)) return undefined;
  const member = ts.isImportSpecifier(declaration) ? (declaration.propertyName ?? declaration.name).text : undefined;
  return { module: parent.moduleSpecifier.text, member };
}

function boundCall(callee: ts.Expression, checker: ts.TypeChecker, depth = 0): Binding | undefined {
  if (ts.isPropertyAccessExpression(callee)) {
    const binding = clientBinding(callee.expression, checker, depth);
    return binding && { module: binding.module, member: callee.name.text };
  }
  return clientBinding(callee, checker, depth);
}

function requestMethod(call: Call, checker: ts.TypeChecker): RequestCall | undefined {
  const callee = call.expression;
  const binding = boundCall(callee, checker);
  if (globalName(callee, checker, "fetch") || (ts.isPropertyAccessExpression(callee) && callee.name.text === "fetch" &&
    globalName(callee.expression, checker, "globalThis", "window", "self"))) return { api: "fetch", member: "fetch" };
  if (binding && clients.has(binding.module) && requestMethods.has(binding.member ?? "request")) {
    return { ...binding, api: binding.member ? `${binding.module}.${binding.member}` : binding.module, member: binding.member ?? "request" };
  }
  return undefined;
}

function propertyName(name: ts.PropertyName | undefined) {
  return name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text.toLowerCase() : undefined;
}

function objectValue(node: ts.ObjectLiteralExpression, name: string, ignoreCase: boolean): Expression {
  for (const item of [...node.properties].reverse()) {
    if (!item.name || !(ts.isIdentifier(item.name) || ts.isStringLiteral(item.name) || ts.isNumericLiteral(item.name))) continue;
    if ((ignoreCase ? item.name.text.toLowerCase() : item.name.text) !== name) continue;
    if (ts.isPropertyAssignment(item)) return item.initializer;
    if (ts.isShorthandPropertyAssignment(item)) return item.name;
  }
}

function property(object: Expression, name: string, checker: ts.TypeChecker): Expression {
  const node = resolve(object, checker);
  return node && ts.isObjectLiteralExpression(node) ? objectValue(node, name, true) : undefined;
}

function environmentProvider(expression: Expression, checker: ts.TypeChecker): CredentialSource["provider"] | undefined {
  const node = resolve(expression, checker);
  if (!node || !ts.isPropertyAccessExpression(node) || node.name.text !== "env") return undefined;
  if (globalName(node.expression, checker, "process")) return "process.env";
  if (globalName(node.expression, checker, "Bun")) return "Bun.env";
  if (ts.isMetaProperty(node.expression) && node.expression.keywordToken === ts.SyntaxKind.ImportKeyword) return "import.meta.env";
}

function environmentReference(node: ts.Node, checker: ts.TypeChecker): CredentialSource | undefined {
  let provider: CredentialSource["provider"] | undefined;
  let reference: string | undefined;
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    provider = environmentProvider(node.expression, checker);
    reference = ts.isPropertyAccessExpression(node) ? node.name.text : staticText(node.argumentExpression, checker);
  } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const { expression, name } = node.expression;
    if (name.text === "get" && ts.isPropertyAccessExpression(expression) && expression.name.text === "env" &&
      globalName(expression.expression, checker, "Deno")) {
      provider = "Deno.env";
      reference = staticText(node.arguments[0], checker);
    }
  } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && ts.isVariableDeclaration(node.parent.parent)) {
    provider = environmentProvider(node.parent.parent.initializer, checker);
    const name = node.propertyName ?? node.name;
    if (ts.isIdentifier(name) || ts.isStringLiteral(name)) reference = name.text;
  }
  if (!provider || !reference || !/^[A-Za-z_]\w{0,127}$/.test(reference)) return undefined;
  const file = node.getSourceFile();
  const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
  const endLine = file.getLineAndCharacterOfPosition(node.getEnd()).line;
  return { provider, reference, file: file.fileName.slice(1), line: line + 1, endLine: endLine + 1 };
}

function credentialReferences(expression: Expression, checker: ts.TypeChecker, explicit = false) {
  const references = new Map<string, CredentialSource>();
  const seen = new Set<ts.Node>();
  function capture(source: CredentialSource | undefined) {
    if (source && (explicit || credentialName.test(source.reference))) references.set(source.reference, source);
  }
  function visit(node: ts.Node, depth: number) {
    if (seen.has(node) || depth > 20 || ts.isFunctionLike(node)) return;
    seen.add(node);
    capture(environmentReference(node, checker));
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const declaration = ts.isIdentifier(node) ? identifierDeclaration(node, checker) : undefined;
      if (declaration && ts.isBindingElement(declaration)) capture(environmentReference(declaration, checker));
      const value = resolve(node, checker);
      if (value && value !== node) {
        visit(value, depth + 1);
        return;
      }
    }
    ts.forEachChild(node, (child) => visit(child, depth + 1));
  }
  if (expression) visit(expression, 0);
  return references.values();
}

function requestCredentials(call: Call, request: RequestCall, checker: ts.TypeChecker) {
  const [first, second, third] = call.arguments ?? [];
  const initial = resolve(first, checker);
  const configOnly = initial && ts.isObjectLiteralExpression(initial);
  const hasBodyArgument = !configOnly && request.module === "axios" && ["post", "put", "patch"].includes(request.member);
  const wrapped = initial && ts.isNewExpression(initial) && globalName(initial.expression, checker, "Request") ? initial : null;
  const options = configOnly ? first : hasBodyArgument ? third : second ?? wrapped?.arguments?.[1];
  const target = configOnly ? property(first, "url", checker) : wrapped ? wrapped.arguments?.[0] : first;
  const uses = new Map<string, { credential: string; credentialSource: CredentialSource; placement: Placement | null; headerName?: string }>();
  function collect(expression: Expression, placement: Placement | null, explicit = false, headerName?: string) {
    for (const source of credentialReferences(expression, checker, explicit)) {
      uses.set(`${source.reference}:${placement}:${headerName ?? ""}`, { credential: source.reference, credentialSource: source, placement, headerName });
    }
  }

  function header(value: Expression, name?: string) {
    collect(value, name === "authorization" ? "authorization" : name ? "header" : null,
      name === "authorization" || /api[-_]?key|token|cookie/.test(name ?? ""),
      name && /^[a-z\d-]{1,80}$/.test(name) ? name : undefined);
  }
  let headers = resolve(property(options, "headers", checker), checker);
  if (headers && ts.isNewExpression(headers) && globalName(headers.expression, checker, "Headers")) {
    headers = resolve(headers.arguments?.[0], checker);
  }
  if (headers && ts.isObjectLiteralExpression(headers)) {
    for (const item of headers.properties) {
      const name = propertyName(item.name);
      if (ts.isPropertyAssignment(item) || ts.isShorthandPropertyAssignment(item)) {
        const value = ts.isPropertyAssignment(item) ? item.initializer : item.name;
        header(value, name);
      } else if (ts.isSpreadAssignment(item)) collect(item.expression, null);
    }
  } else if (headers && ts.isArrayLiteralExpression(headers)) {
    for (const pair of headers.elements) {
      if (ts.isArrayLiteralExpression(pair)) header(pair.elements[1], staticText(pair.elements[0], checker)?.toLowerCase());
      else collect(pair, null);
    }
  } else collect(headers, null);
  collect(property(options, "params", checker), "query");
  collect(property(options, "searchparams", checker), "query");
  collect(property(options, "query", checker), "query");
  collect(property(options, "auth", checker), "authorization", true);
  const body = property(options, "body", checker) ?? property(options, "data", checker) ?? property(options, "json", checker);
  collect(hasBodyArgument ? second : body, "body");

  const address = resolve(target, checker);
  if (address && ts.isTemplateExpression(address)) {
    let part = address.head.text;
    for (const span of address.templateSpans) {
      if (part.includes("?") && !part.includes("#")) collect(span.expression, "query");
      part += span.literal.text;
    }
  }
  const base = staticText(property(options, "baseurl", checker) ?? property(options, "prefixurl", checker), checker);
  const addressURL = addressOf(target, checker, base);
  // Keep the endpoint shape and never copy query values, fragments, or path segments into a report.
  const path = addressURL?.pathname.split("/").slice(0, 30).map(segment => segment ? "{segment}" : "").join("/");
  const configured = staticText(property(options, "method", checker), checker)?.toUpperCase();
  const defaultMethod = request.member === "fetch" ? "GET" : request.member.toUpperCase();
  const method = configured && verbs.has(configured) ? configured : !property(options, "method", checker) && verbs.has(defaultMethod) ? defaultMethod : undefined;
  return { destination: addressURL?.origin ?? null, method, endpoint: path ? { method: method ?? "HTTP", path } : undefined, uses: [...uses.values()] };
}

function otherOperation(call: Call, checker: ts.TypeChecker): OperationDetails | undefined {
  const binding = boundCall(call.expression, checker);
  const member = binding?.member;
  const empty = { destination: null, credential: null, placement: null };
  if (binding && member) {
    const packageName = binding.module.replace(/^node:/, "");
    const api = `${binding.module}.${member}`;
    if (packageName === "child_process" && processMethods.has(member)) {
      return { ...empty, operation: "process_execution", api, confidence: "A Node.js child process API is called in the source." };
    }
    if (packageName === "fs" || packageName === "fs/promises") {
      const operation = fileReads.has(member) ? "filesystem_read" : fileWrites.has(member) ? "filesystem_write" : null;
      if (operation) return { ...empty, operation, api, confidence: "A Node.js filesystem API is called in the source." };
    }
    if (messaging.has(binding.module) && messageMethods.has(member)) {
      return { ...empty, operation: "messaging", api, confidence: "A supported messaging library method is called in the source." };
    }
  }
  const callee = call.expression;
  let name: string | undefined;
  if (ts.isPropertyAccessExpression(callee)) {
    name = callee.name.text;
    const receiver = callee.expression;
    const local = resolve(receiver, checker);
    if (!binding && local && ts.isObjectLiteralExpression(local) && objectValue(local, name, false)) return undefined;
    const ethereum = globalName(receiver, checker, "ethereum") || (ts.isPropertyAccessExpression(receiver) &&
      receiver.name.text === "ethereum" && globalName(receiver.expression, checker, "window", "globalThis"));
    if (name === "request" && ethereum) name = staticText(property(call.arguments?.[0], "method", checker), checker);
  } else if (binding && walletLibraries.has(binding.module)) name = member;
  if (name && binding && walletLibraries.has(binding.module) && initializers.has(name)) {
    return { ...empty, operation: "client_initialization", api: `${binding.module}.${name}`, confidence: "A recognized Web3 client constructor or factory is called." };
  }
  if (ts.isNewExpression(call)) return undefined;
  const functionName = staticText(property(call.arguments[0], "functionname", checker), checker);
  const operation = name === "writeContract" && functionName === "approve" ? "token_approval" : name && walletMethods.get(name);
  if (name && operation) return { ...empty, operation, api: binding && walletLibraries.has(binding.module) ? `${binding.module}.${name}` : name,
    confidence: "The call matches a recognized wallet or chain API pattern. Review its source for the provider and arguments." };
}

const printer = ts.createPrinter({ removeComments: true });

function evidence(call: ts.Node, source: ts.SourceFile): string {
  const redacted = ts.transform(call, [(context) => (node) => {
    const visit: ts.Visitor = (part) => {
      if (ts.isStringLiteralLike(part)) return ts.factory.createStringLiteral(webURL(part.text)?.origin ?? "[literal]");
      if (ts.isTemplateExpression(part) || ts.isRegularExpressionLiteral(part) ||
        ts.isNumericLiteral(part) || ts.isBigIntLiteral(part)) return ts.factory.createStringLiteral("[literal]");
      return ts.visitEachChild(part, visit, context);
    };
    return ts.visitNode(node, visit) as ts.Node;
  }]);
  try {
    const snippet = printer.printNode(ts.EmitHint.Unspecified, redacted.transformed[0], source);
    return snippet.length <= 700 ? snippet : `${snippet.slice(0, 697)}...`;
  } finally {
    redacted.dispose();
  }
}

function programFor(files: SourceFile[]) {
  const source = new Map(files.map(({ path, text }) => [`/${path}`, text]));
  const host: ts.CompilerHost = {
    getSourceFile: (file, options) => {
      const text = source.get(file);
      return text === undefined ? undefined : ts.createSourceFile(file, text, options, true);
    },
    fileExists: (file) => source.has(file),
    readFile: (file) => source.get(file),
    writeFile: () => undefined,
    getDefaultLibFileName: () => "",
    getCurrentDirectory: () => "/",
    getCanonicalFileName: (file) => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  };
  return ts.createProgram({
    rootNames: [...source.keys()],
    options: {
      noLib: true,
      noResolve: true,
      allowJs: true,
      jsx: ts.JsxEmit.Preserve,
      target: ts.ScriptTarget.Latest,
      module: ts.ModuleKind.ESNext,
      moduleDetection: ts.ModuleDetectionKind.Force,
    },
    host,
  });
}

export function scanRepository(source: SourceFiles) {
  const observations: Observation[] = [];
  const references = new Map<string, CredentialSource>();
  const coverage: Coverage = {
    analyzedFiles: [],
    unsupportedFiles: [...source.unsupportedFiles],
    parseFailures: [],
    unresolvedDestinations: [],
    limits: [...source.limits],
    ...(source.excludedFiles?.length ? { excludedFiles: source.excludedFiles } : {}),
  };
  const metadata = readSkillMetadata(source, coverage);
  const files = [...source.files, ...fencedSource(source, coverage)];
  const inputs = files.map((file, index) => {
    const language = file.language ?? sourceLanguage(file.path);
    let compilerPath: string | undefined;
    if (language === "javascript" || language === "typescript") {
      const ext = /\.(?:[cm]?[jt]s|[jt]sx)$/i.exec(file.path)?.[0];
      // TypeScript infers syntax from the filename. Extensionless scripts need a
      // virtual filename, while ordinary modules keep their original identity.
      compilerPath = ext && ext === ext.toLowerCase() ? file.path
        : `\u0001/${index}${ext?.toLowerCase() ?? (language === "typescript" ? ".ts" : ".js")}`;
    }
    return { file, language, compilerPath };
  });
  const mapped = new Map<string, SourceFile>();
  const jsInputs = inputs.flatMap(({ file, compilerPath }) => {
    if (!compilerPath) return [];
    mapped.set(compilerPath, file);
    return [{ ...file, path: compilerPath }];
  });
  const program = programFor(jsInputs);
  const checker = program.getTypeChecker();
  const counts = new Map<string, number>();
  const languages = new Map<string, Set<string>>();
  let omitted = false;

  function mapReference(ref: CredentialSource): CredentialSource {
    const file = mapped.get(ref.file);
    if (!file) return ref;
    const offset = file.lineOffset ?? 0;
    return { ...ref, file: file.origin ?? file.path, line: ref.line + offset, endLine: (ref.endLine ?? ref.line) + offset };
  }

  function remember(ref: CredentialSource) {
    if (references.size < 600) references.set(`${ref.reference}:${ref.file}:${ref.line}`, ref);
  }

  function record(item: Omit<Observation, "id" | "fingerprint">, pattern: boolean) {
    if (observations.length >= limit) { omitted = true; return; }
    const fingerprint = createHash("sha256").update(JSON.stringify([item.operation, item.api, item.file, item.credential,
      item.credentialSource?.reference, item.destination, item.method, item.endpoint?.path, item.placement, item.headerName])).digest("hex").slice(0, 24);
    const count = (counts.get(fingerprint) ?? 0) + 1;
    counts.set(fingerprint, count);
    const id = `access-${fingerprint}-${count}`;
    observations.push({ ...item, id, fingerprint, ruleId: item.ruleId ?? `flowmead.${pattern ? "pattern." : ""}${item.operation}`, ruleVersion: item.ruleVersion ?? (pattern ? 1 : 2) });
    if (item.operation === "external_api" && !item.destination) coverage.unresolvedDestinations.push(id);
    if (item.credentialSource) remember(item.credentialSource);
  }

  for (const { file, language, compilerPath } of inputs) {
    const path = file.origin ?? file.path;
    const offset = file.lineOffset ?? 0;
    if (!language) {
      if (!coverage.unsupportedFiles.includes(path)) coverage.unsupportedFiles.push(path);
      continue;
    }
    const syntax = compilerPath ? program.getSourceFile(`/${compilerPath}`) : undefined;
    if (compilerPath && (!syntax || program.getSyntacticDiagnostics(syntax).some((issue) => issue.category === ts.DiagnosticCategory.Error))) {
      coverage.parseFailures.push(file.origin ? `${path}:${offset + 1}` : path);
      continue;
    }
    if (!coverage.analyzedFiles.includes(path)) coverage.analyzedFiles.push(path);
    const paths = languages.get(language) ?? new Set<string>();
    paths.add(path);
    languages.set(language, paths);
    if (!syntax) {
      scanPolyglot(file, language, item => record(item, true));
      continue;
    }
    const parsed = syntax;
    function observe(call: ts.Node, details: OperationDetails) {
      if (observations.length >= limit) { omitted = true; return; }
      const { line } = parsed.getLineAndCharacterOfPosition(call.getStart(parsed));
      const endLine = parsed.getLineAndCharacterOfPosition(call.getEnd()).line;
      record({ ...details, file: path, line: line + offset + 1, endLine: endLine + offset + 1,
        ...(details.credentialSource ? { credentialSource: mapReference(details.credentialSource) } : {}), code: evidence(call, parsed) }, false);
    }
    function visit(node: ts.Node) {
      if (ts.isCallExpression(node) || ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node) || ts.isBindingElement(node)) {
        const source = environmentReference(node, checker);
        if (source) {
          const credential = credentialName.test(source.reference);
          observe(node, { operation: "environment_read", destination: null, credential: null, placement: null,
            ...(credential ? { credentialSource: source } : {}), api: source.provider + "." + source.reference,
            confidence: "A recognized environment reference is read in source." });
        }
      }
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const request = ts.isCallExpression(node) && requestMethod(node, checker);
        if (request) {
          const { destination, method, endpoint, uses } = requestCredentials(node, request, checker);
          for (const use of uses.length ? uses : [{ credential: null, placement: null }]) {
            observe(node, { operation: "external_api", api: request.api, destination, method, endpoint, ...use,
              confidence: destination ? "A supported request call has a static destination." : "A supported request call has a destination that depends on runtime values." });
          }
        } else {
          const operation = otherOperation(node, checker);
          if (operation) observe(node, operation);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(parsed);
  }
  inspectInstructions(source, coverage, item => record(item, false));
  coverage.languages = Array.from(languages, ([language, paths]) => ({
    name: languageName(language), files: paths.size,
    method: language === "javascript" || language === "typescript" ? "syntax" as const
      : hasLanguageRules(language) ? "patterns" as const : "generic" as const,
  })).sort((a, b) => a.name.localeCompare(b.name));
  if (coverage.languages.some(item => item.method !== "syntax")) {
    coverage.limits.push("Pattern checks identify recognizable API calls. Runtime types, wrappers and credential flows are not resolved for these languages.");
  }
  if (coverage.languages.some(item => item.method === "generic")) {
    coverage.limits.push("Languages marked general patterns have no dedicated rules. Only shared access patterns were checked.");
  }
  if (omitted) coverage.limits.push(`The report reached the ${limit}-observation limit.`);
  if (references.size === 600) coverage.limits.push("The report reached the 600 credential-reference limit.");
  return { observations, coverage, ...metadata, credentialReferences: [...references.values()] };
}

export type RepositoryScan = ReturnType<typeof scanRepository>;
