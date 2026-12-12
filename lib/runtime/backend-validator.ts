// Restricted WebAssembly v1 integer ABI. Admission rebuilds every function body.
// No guest controls the instruction counter, entry point or imported host object.
export const wasmLimits = Object.freeze({
  fuel: 100_000, timeoutMs: 15_000, memoryBytes: 16 * 65_536, moduleBytes: 65_536, requests: 32,
});
export type WasmErrorCode = "disabled" | "unavailable" | "invalid-module" | "fuel-exhausted" | "timed-out" | "stopped" | "trapped" | "broker-limit" | "broker-denied";
export class WasmRuntimeError extends Error {
  constructor(readonly code: WasmErrorCode, message: string) { super(message); this.name = "WasmRuntimeError"; }
}
function reject(reason: string): never { throw new WasmRuntimeError("invalid-module", reason); }

class Reader {
  at = 0;
  constructor(readonly bytes: Uint8Array) {}
  get remaining() { return this.bytes.length - this.at; }
  byte() {
    if (!this.remaining) reject("Truncated WebAssembly module.");
    return this.bytes[this.at++];
  }
  take(count: number) {
    if (!Number.isSafeInteger(count) || count < 0 || count > this.remaining) reject("Invalid WebAssembly section length.");
    const result = this.bytes.subarray(this.at, this.at + count);
    this.at += count;
    return result;
  }
  uint(max = 0xffffffff) {
    let value = 0;
    for (let n = 0; n < 5; n++) {
      const byte = this.byte();
      value += (byte & 0x7f) * 2 ** (7 * n);
      if (!(byte & 0x80)) {
        if (value > max || (n > 0 && byte === 0)) reject("Unsupported WebAssembly index or resource limit.");
        return value;
      }
    }
    return reject("Invalid WebAssembly integer.");
  }
  signed() {
    let value = 0;
    for (let n = 0; n < 5; n++) {
      const b = this.byte();
      value += (b & 127) * 2 ** (n * 7);
      if (!(b & 128)) {
        if (b & 64) value -= 2 ** ((n + 1) * 7);
        if (value < -2147483648 || value > 2147483647) reject("Invalid i32 constant.");
        return value;
      }
    }
    return reject("Invalid signed i32 constant.");
  }
  name() {
    const bytes = this.take(this.uint(32));
    return String.fromCharCode(...bytes);
  }
  expect(n: number) { if (this.byte() !== n) reject("Unsupported WebAssembly declaration."); }
  end() { if (this.remaining) reject("Unexpected trailing WebAssembly bytes."); }
}
function u32(value: number): number[] {
  const out = [];
  do {
    const part = value % 128;
    value = Math.floor(value / 128);
    out.push(part + (value ? 128 : 0));
  } while (value);
  return out;
}

interface Signature { args: number; results: number }
function readTypes(reader: Reader) {
  const entries: Signature[] = [];
  const count = reader.uint(32);
  for (let i = 0; i < count; i++) {
    reader.expect(0x60);
    const args = reader.uint(8);
    for (let j = 0; j < args; j++) reader.expect(0x7f);
    const results = reader.uint(1);
    if (results) reader.expect(0x7f);
    entries.push({ args, results });
  }
  return entries;
}
function readImports(reader: Reader, types: Signature[]) {
  if (reader.uint() !== 2) reject("The module must import only nimoros.fuel and nimoros.request.");
  for (let i = 0; i < 2; i++) {
    if (reader.name() !== "nimoros" || reader.name() !== (i === 0 ? "fuel" : "request")) reject("Unsupported WebAssembly host import.");
    reader.expect(0); // imports can only be functions
    const type = types[reader.uint(types.length - 1)];
    if (!type || type.args !== i || type.results !== i) reject("Unsupported host function signature.");
  }
}

function instrumentBody(reader: Reader, functionIndex: number, args: number, budget: { instructions: number }) {
  const groups = reader.uint(64);
  let locals = args;
  for (let i = 0; i < groups; i++) {
    locals += reader.uint(128);
    if (locals > 128) reject("Local variable limit exceeded.");
    reader.expect(0x7f);
  }
  const out = [...reader.bytes.subarray(0, reader.at)];
  const blocks: number[] = [0]; // implicit function block
  while (blocks.length) {
    if (++budget.instructions > 8192) reject("Module instruction limit exceeded.");
    const start = reader.at;
    const op = reader.byte();
    if (op === 0x02 || op === 0x03 || op === 0x04) {
      const result = reader.byte();
      if (result !== 0x40 && result !== 0x7f) reject("Unsupported block signature.");
      blocks.push(op);
      if (blocks.length > 32) reject("Control nesting limit exceeded.");
    } else if (op === 0x05) {
      if (blocks.at(-1) !== 0x04) reject("Invalid else block.");
      blocks[blocks.length - 1] = op;
    } else if (op === 0x0b) blocks.pop();
    else if (op === 0x0c || op === 0x0d) reader.uint(blocks.length - 1);
    else if (op === 0x10) {
      // Acyclic direct calls bound guest stack use independently of VM traps.
      reader.uint(functionIndex - 1);
    } else if (op === 0x20 || op === 0x21 || op === 0x22) reader.uint(locals - 1);
    else if ([0x28,0x2c,0x2d,0x2e,0x2f,0x36,0x3a,0x3b].includes(op)) {
      reader.uint(2); reader.uint();
    } else if (op === 0x3f || op === 0x40) reader.expect(0);
    else if (op === 0x41) reader.signed();
    else if (!(op === 0x00 || op === 0x01 || op === 0x0f || op === 0x1a || op === 0x1b ||
      (op >= 0x45 && op <= 0x4f) || (op >= 0x67 && op <= 0x78))) reject("Instruction outside the supported integer ABI.");
    // Insert call 0 (immutable trusted fuel import) at each instruction boundary,
    // including loop back-edges. V8 validates the instrumented body before use.
    out.push(0x10, 0, ...reader.bytes.subarray(start, reader.at));
  }
  reader.end();
  return out;
}

export function admitWasm(input: Uint8Array): Uint8Array {
  if (!(input instanceof Uint8Array) || input.byteLength > wasmLimits.moduleBytes) reject("Module exceeds 64 KiB.");
  const reader = new Reader(input);
  const header = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0];
  for (const value of header) reader.expect(value);
  const out = [...header];
  let types: Signature[] = [], functions: number[] = [], prior = 0, minPages = -1;
  let sawImport = false, sawRun = false, sawCode = false;
  const budget = {instructions:0};
  while (reader.remaining) {
    const section = reader.byte();
    if (section <= prior) reject("Duplicate or unordered WebAssembly section.");
    prior = section;
    const part = new Reader(reader.take(reader.uint(wasmLimits.moduleBytes)));
    let content: readonly number[] | Uint8Array = part.bytes;
    if (section === 1) types = readTypes(part);
    else if (section === 2) { readImports(part, types); sawImport = true; }
    else if (section === 3) {
      const count = part.uint(32);
      functions = Array.from({length:count}, () => part.uint(types.length - 1));
    } else if (section === 5) {
      if (part.uint() !== 1 || part.byte() !== 1) reject("Only one private, explicitly bounded memory is supported.");
      minPages = part.uint(16);
      if (part.uint(16) < minPages) reject("Invalid memory maximum.");
    } else if (section === 7) {
      if (part.uint() !== 1 || part.name() !== "run" || part.byte() !== 0) reject("Export only run(): i32.");
      const index = part.uint(functions.length + 1) - 2;
      const type = types[functions[index]];
      if (!type || type.args !== 0 || type.results !== 1) reject("The run export must be a defined () -> i32 function.");
      sawRun = true;
    } else if (section === 10) {
      const count = part.uint(32);
      if (!count || count !== functions.length) reject("Function body count mismatch.");
      const code = u32(count);
      for (let i = 0; i < count; i++) {
        const body = new Reader(part.take(part.uint(wasmLimits.moduleBytes)));
        const instrumented = instrumentBody(body, i + 2, types[functions[i]].args, budget);
        code.push(...u32(instrumented.length), ...instrumented);
      }
      content = code; sawCode = true;
    } else if (section === 11) {
      const count = part.uint(16);
      for (let i = 0; i < count; i++) {
        if (part.uint() !== 0 || minPages < 0) reject("Only active data inside private memory is supported.");
        part.expect(0x41);
        const offset = part.signed();
        part.expect(0x0b);
        const size = part.uint(wasmLimits.moduleBytes);
        if (offset < 0 || offset + size > minPages * 65536) reject("Data lies outside declared memory.");
        part.take(size);
      }
    } else reject("Unsupported module section. WASI, tables, shared memory and start functions are disabled.");
    part.end();
    out.push(...u32(section), ...u32(content.length));
    for (const value of content) out.push(value);
  }
  if (!sawImport || !sawRun || !sawCode) reject("Required NIMOROS module ABI is missing.");
  return Uint8Array.from(out);
}
