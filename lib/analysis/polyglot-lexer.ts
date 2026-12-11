export interface Token {
  kind: "word" | "literal" | "symbol";
  value: string;
  start: number;
  end: number;
  line: number;
  endLine: number;
  pair?: number;
  constant?: boolean;
}

// Only literal tokens retain their contents, so a call-looking string or comment
// cannot itself become a finding. The scanner never evaluates escape sequences.
export function lexSource(text: string, language: string): Token[] {
  const tokens: Token[] = [];
  const brackets: number[] = [];
  const commandLanguage = language === "shell" || language === "powershell";
  const hashComments = !["java", "go", "rust", "kotlin", "swift", "csharp", "c", "cpp", "lua"].includes(language);
  const slashComments = !["python", "ruby", "shell", "powershell", "lua", "perl", "r", "julia"].includes(language);
  const dashComments = ["lua", "sql", "haskell", "ada", "elm", "vhdl"].includes(language);
  const semicolonComments = ["lisp", "clojure", "scheme", "racket", "assembly"].includes(language);
  const blockComment = ["haskell", "elm"].includes(language) ? ["{-", "-}"]
    : ["fsharp", "ocaml", "pascal"].includes(language) ? ["(*", "*)"]
    : ["lisp", "scheme", "racket"].includes(language) ? ["#|", "|#"]
    : language === "julia" ? ["#=", "=#"] : undefined;
  let offset = 0;
  let line = 1;
  const prefix = /(?:[uUbBrRfF]{1,2})(?=["'])/y;
  const rustRaw = /(?:br|r)(#{0,64})"/y;
  const cppRaw = /(?:u8|[uUL])?R"([^\s()\\]{0,16})\(/y;
  const luaLong = /\[(=*)\[/y;
  const multilineMarker = /<<<[ \t]*['"]?([A-Za-z_]\w*)['"]?[ \t]*\r?\n/y;
  const shellHeredoc = /<<(-?)[ \t]*['"]?([A-Za-z_]\w*)['"]?[ \t]*(?:#[^\n]*)?\r?\n/y;
  function at(pattern: RegExp) {
    pattern.lastIndex = offset;
    return pattern.exec(text);
  }
  function advance(end: number) {
    while (offset < end) if (text[offset++] === "\n") line++;
  }
  function through(terminal: string, from: number) {
    const end = text.indexOf(terminal, from);
    advance(end < 0 ? text.length : end + terminal.length);
  }
  function lineEnd(start: number) {
    const newline = text.indexOf("\n", start);
    return newline < 0 ? text.length : newline;
  }

  while (offset < text.length) {
    const character = text[offset];
    if (/\s/.test(character)) { advance(offset + 1); continue; }
    const first = offset;
    const firstLine = line;
    if (blockComment && text.startsWith(blockComment[0], offset)) {
      let depth = 1;
      advance(offset + 2);
      while (depth && offset < text.length) {
        if (text.startsWith(blockComment[0], offset)) { depth++; advance(offset + 2); }
        else if (text.startsWith(blockComment[1], offset)) { depth--; advance(offset + 2); }
        else advance(offset + 1);
      }
      continue;
    }
    if ((hashComments && character === "#") || (slashComments && text.startsWith("//", offset)) ||
        (dashComments && text.startsWith("--", offset)) || (semicolonComments && character === ";") ||
        (language === "erlang" && character === "%") || (language === "fortran" && character === "!")) {
      if (language === "lua" && text.startsWith("--[", offset)) {
        offset += 2;
        const start = at(luaLong);
        if (start) { through("]" + start[1] + "]", offset + start[0].length); continue; }
      }
      advance(lineEnd(offset));
      continue;
    }
    if (slashComments && text.startsWith("/*", offset)) {
      if (["rust", "swift", "kotlin", "scala"].includes(language)) {
        let depth = 1;
        advance(offset + 2);
        while (depth && offset < text.length) {
          if (text.startsWith("/*", offset)) { depth++; advance(offset + 2); }
          else if (text.startsWith("*/", offset)) { depth--; advance(offset + 2); }
          else advance(offset + 1);
        }
      } else through("*/", offset + 2);
      continue;
    }
    if (language === "powershell" && text.startsWith("<#", offset)) { through("#>", offset + 2); continue; }
    if (language === "ruby" && text.startsWith("=begin", offset) && (offset === 0 || text[offset - 1] === "\n")) {
      through("\n=end", offset + 6); advance(lineEnd(offset)); continue;
    }

    // Consume heredocs as a unit. Their contents are data even when they look like code.
    const heredoc = language === "php" ? at(multilineMarker) : language === "shell" ? at(shellHeredoc) : null;
    if (heredoc) {
      const delimiter = heredoc[language === "php" ? 1 : 2];
      advance(offset + heredoc[0].length);
      while (offset < text.length) {
        const end = lineEnd(offset);
        const terminal = text.slice(offset, end).trim();
        advance(Math.min(end + 1, text.length));
        if (terminal === delimiter || (language === "php" && terminal === delimiter + ";")) break;
      }
      tokens.push({ start: first, end: offset, kind: "literal", value: "", line: firstLine, endLine: line, constant: false });
      continue;
    }
    const raw = language === "rust" ? at(rustRaw) : language === "cpp" ? at(cppRaw) : language === "lua" ? at(luaLong) : null;
    if (raw) {
      const terminator = language === "rust" ? '"' + raw[1] : language === "cpp" ? ")" + raw[1] + '"' : "]" + raw[1] + "]";
      const start = offset + raw[0].length;
      const end = text.indexOf(terminator, start);
      advance(end < 0 ? text.length : end + terminator.length);
      tokens.push({ start: first, end: offset, kind: "literal", value: end < 0 ? "" : text.slice(start, end), line: firstLine, endLine: line, constant: end >= 0 });
      continue;
    }

    const stringPrefix = language === "python" ? at(prefix)?.[0] ?? "" : "";
    const quote = text[offset + stringPrefix.length];
    // Rust lifetimes are identifiers rather than quoted characters.
    if (language === "rust" && quote === "'" && /^'[a-zA-Z_]\w*(?![\w'])/.test(text.slice(offset, offset + 256))) {
      advance(offset + 1);
      continue;
    }
    if (quote === "'" || quote === '"' || quote === "`") {
      advance(offset + stringPrefix.length);
      const delimiter = (!commandLanguage && text.startsWith(quote.repeat(3), offset)) ? quote.repeat(3) : quote;
      advance(offset + delimiter.length);
      const start = offset;
      const verbatim = language === "csharp" && text[first - 1] === "@";
      const escapes = !(language === "go" && quote === "`") && !(commandLanguage && quote === "'") && !verbatim;
      let constant = !/[fb]/i.test(stringPrefix) && !(quote === "`" && language !== "go") && text[first - 1] !== "$";
      while (offset < text.length) {
        if ((verbatim || (language === "powershell" && quote === "'")) && text.startsWith(quote + quote, offset)) {
          constant = false; advance(offset + 2); continue;
        }
        if (text.startsWith(delimiter, offset)) break;
        if (escapes && text[offset] === "\\") {
          constant = false; advance(Math.min(offset + 2, text.length)); continue;
        }
        advance(offset + 1);
      }
      const value = text.slice(start, offset);
      constant &&= offset < text.length && !value.includes("\n") && !/[\u0000-\u001f]/.test(value);
      if (quote !== "'" && (commandLanguage || ["ruby", "kotlin", "php", "swift", "perl", "dart", "groovy"].includes(language))) {
        constant &&= !/[$]|#\{|\\\(/.test(value);
      }
      advance(Math.min(offset + delimiter.length, text.length));
      tokens.push({ start: first, end: offset, kind: "literal", value, line: firstLine, endLine: line, constant });
      continue;
    }
    if (/[A-Za-z_]/.test(character)) {
      const wordChars = commandLanguage ? /[A-Za-z0-9_-]/ : /[A-Za-z0-9_]/;
      while (offset < text.length && wordChars.test(text[offset])) offset++;
      tokens.push({ start: first, end: offset, kind: "word", value: text.slice(first, offset), line, endLine: line });
      continue;
    }
    const two = text.slice(offset, offset + 2);
    const value = ["::", "->", "?.", "&.", "&&", "||", ">>", "=="].includes(two) ? two : character;
    advance(offset + value.length);
    const token: Token = { start: first, end: offset, kind: "symbol", value, line, endLine: line };
    const index = tokens.length;
    if (value === "(" || value === "[" || value === "{") brackets.push(index);
    else if (value === ")" || value === "]" || value === "}") {
      const start = brackets.at(-1);
      const expected = value === ")" ? "(" : value === "]" ? "[" : "{";
      if (start !== undefined && tokens[start].value === expected) {
        brackets.pop(); tokens[start].pair = index; token.pair = start;
      }
    }
    tokens.push(token);
  }
  return tokens;
}
