export const maxAuditBytes = 2 * 1024 * 1024;
const outcomes = ["running", "completed", "denied", "stopped", "failed", "timed_out"] as const;
const actions = ["started", "request", "allowed", "denied", "stopped", "completed", "failed", "timed_out"] as const;
const operations = ["module", "read", "write", "fetch", "credential", "process", "other"] as const;

export interface RuntimeAuditEvent {
  at: string;
  type: typeof actions[number];
  operation: typeof operations[number];
}
export interface RuntimeAuditRun {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  status: typeof outcomes[number];
  digest: string;
  policyDigest: string;
  backend: "wasm";
  events: RuntimeAuditEvent[];
}
export interface RuntimeAuditExport { schema: "nimoros.runtime-audit/1"; runs: RuntimeAuditRun[] }

function invalid(): never { throw new Error("Choose a valid NIMOROS runtime audit export (version 1, up to 2 MiB)."); }
function fields(input: unknown, keys: string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !keys.includes(key))) return invalid();
  return input as Record<string, unknown>;
}
function member<T extends string>(value: unknown, valid: readonly T[]): T {
  const match = valid.find(item => item === value);
  return match ?? invalid();
}
function stamp(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
    !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) return invalid();
  return value;
}
function digest(value: unknown) {
  if (typeof value !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value)) return invalid();
  return value;
}
function toRun(input: unknown): RuntimeAuditRun {
  const row = fields(input, ["id", "startedAt", "finishedAt", "status", "digest", "policyDigest", "backend", "events"]);
  if (typeof row.id !== "string" || !/^(?:(?:run-)?[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}|run-[a-f\d]{32})$/.test(row.id) ||
    row.backend !== "wasm" || !Array.isArray(row.events) || row.events.length > 128) return invalid();
  return { id: row.id, backend: "wasm", startedAt: stamp(row.startedAt), finishedAt: row.finishedAt === null ? null : stamp(row.finishedAt),
    digest: digest(row.digest), policyDigest: digest(row.policyDigest), status: member(row.status, outcomes),
    events: row.events.map(input => {
      const event = fields(input, ["at", "type", "operation"]);
      return { at: stamp(event.at), type: member(event.type, actions), operation: member(event.operation, operations) };
    }) };
}
export function parseRuntimeAudit(json: string): RuntimeAuditExport {
  if (json.length > maxAuditBytes || new TextEncoder().encode(json).length > maxAuditBytes) return invalid();
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { return invalid(); }
  const data = fields(parsed, ["schema", "runs"]);
  if (data.schema !== "nimoros.runtime-audit/1" || !Array.isArray(data.runs) || data.runs.length > 100) return invalid();
  const runs = data.runs.map(toRun);
  if (new Set(runs.map(run => run.id)).size !== runs.length) return invalid();
  return { schema: data.schema, runs };
}
