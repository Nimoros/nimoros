import { analyzeEvidence, sensitiveQuestion, type AnalystAnswer, type RankingInput } from "../analyst";
import type { Report } from "../model";
import { comparableReports } from "../workspace";
import { isRecord, readBytes, WorkspaceError } from "./http";

export type EvidenceLookup = (workspace: string, id: string) => Promise<Report | undefined>;
export type AnalystProvider = (input: RankingInput, signal: AbortSignal) => Promise<unknown>;

export function configuredAnalyst(transport: typeof fetch = fetch, configuration: Record<string, string | undefined> = process.env): AnalystProvider | null {
  const key = configuration.NIMOROS_ANALYST_OPENAI_KEY;
  const model = configuration.NIMOROS_ANALYST_MODEL;
  if (!key || !model || !/^[a-zA-Z0-9._-]{1,128}$/.test(model)) return null;
  return async (input, signal) => {
    const response = await transport("https://api.openai.com/v1/responses", {
      method: "POST", signal, redirect: "error", cache: "no-store",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, store: false, tools: [], max_output_tokens: 384,
        instructions: "Rank all supplied evidence IDs for the selected review topic. Return each ID exactly once.",
        input: JSON.stringify(input),
        text: { format: { type: "json_schema", name: "evidence_order", strict: true,
          schema: { type: "object", properties: { order: { type: "array", items: { type: "string", enum: input.facts.map(f => f.id) } } },
            required: ["order"], additionalProperties: false } } },
      }),
    });
    if (!response.ok) { await response.body?.cancel(); throw new Error("Provider unavailable."); }
    const data: unknown = JSON.parse((await readBytes(response, 64 * 1024, "Response exceeds limit.")).toString("utf8"));
    if (!isRecord(data) || data.status !== "completed" || !Array.isArray(data.output)) throw new Error("Invalid response.");
    const content = data.output.filter(item => isRecord(item) && item.type === "message").flatMap(item => Array.isArray(item.content) ? item.content : []);
    if (content.length !== 1 || !isRecord(content[0]) || content[0].type !== "output_text" || typeof content[0].text !== "string") throw new Error("Invalid output.");
    return JSON.parse(content[0].text);
  };
}

function answerOrder(result: unknown, ids: string[]) {
  if (!isRecord(result) || Object.keys(result).length !== 1 || !Array.isArray(result.order) ||
    result.order.length !== ids.length || !result.order.every(id => typeof id === "string" && ids.includes(id)) ||
    new Set(result.order).size !== ids.length) throw new Error("Unknown or missing citation.");
  return result.order as string[];
}

const active = new Set<string>();
const recent: number[] = [];

export async function explainReport(workspace: string, input: unknown, lookup: EvidenceLookup, provider: AnalystProvider | null,
  signal = new AbortController().signal, timeoutMs = 6500): Promise<AnalystAnswer> {
  const validId = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
  if (!isRecord(input) || !validId(input.reportId) || (input.beforeId !== undefined && !validId(input.beforeId)) ||
    typeof input.question !== "string" || !input.question.trim() || input.question.length > 400 ||
    (input.consent !== undefined && typeof input.consent !== "boolean")) throw new WorkspaceError("Select a report and enter a question of up to 400 characters.", 400);
  const beforeId = input.beforeId as string | undefined;
  const [report, before] = await Promise.all([lookup(workspace, input.reportId as string), beforeId ? lookup(workspace, beforeId) : null]);
  if (!report || (beforeId && !before)) throw new WorkspaceError("The selected snapshot is unavailable in this workspace.", 404);
  if (before && (report.id === before.id || !comparableReports(report, before))) throw new WorkspaceError("Choose a different snapshot from the same project and source scope.", 400);
  const { answer, ranking } = analyzeEvidence(report, before ?? null, input.question);
  if (!input.consent) return answer;
  if (sensitiveQuestion(input.question)) return { ...answer, notice: "Possible secret detected. The explanation was generated locally." };
  if (!provider) return { ...answer, notice: "The optional model provider is unconfigured. Showing the local explanation." };
  if (!ranking.facts.length) return { ...answer, notice: "No eligible evidence was available for model ranking." };
  const now = Date.now();
  while (recent.length && recent[0] <= now - 60_000) recent.shift();
  if (active.has(workspace) || active.size >= 4 || recent.length >= 30) return { ...answer, notice: "Model capacity is busy. Showing the local explanation." };
  active.add(workspace); recent.push(now);
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (signal.aborted) throw new Error("Request cancelled.");
    const expiry = new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("Request ended.")), { once: true }));
    const result = await Promise.race([provider(ranking, controller.signal), expiry]);
    const items = new Map(answer.evidence.map(e => [e.id, e]));
    const order = answerOrder(result, [...items.keys()]);
    return { ...answer, source: "provider", evidence: order.map(id => items.get(id)!) };
  } catch {
    return { ...answer, notice: "Model ranking was unavailable or invalid. Showing the local explanation." };
  } finally {
    clearTimeout(timer); signal.removeEventListener("abort", abort); controller.abort(); active.delete(workspace);
  }
}
