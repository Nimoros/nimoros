import assert from "node:assert/strict";
import { test } from "node:test";
import { analystQuestions } from "../analyst";
import { dynamicConnector, marketV1, marketV11, transactionHelper } from "../fixtures";
import type { Report } from "../model";
import { configuredAnalyst, explainReport, type AnalystProvider } from "./analyst";

const owned = new Map([marketV1, marketV11, dynamicConnector, transactionHelper].map(r => [r.id, r]));
const lookup = async (w: string, id: string) => w === "first" ? owned.get(id) : undefined;
const input = { reportId: marketV11.id, question: analystQuestions.credentials, consent: true };

test("analyst checks both snapshots before contacting any model and rejects incomparable sources", async () => {
  let calls = 0;
  const provider: AnalystProvider = async () => { calls++; return {}; };
  for (const data of [input, { ...input, beforeId: marketV1.id }]) await assert.rejects(explainReport("other", data, lookup, provider), /unavailable/);
  await assert.rejects(explainReport("first", { ...input, beforeId: "private" }, lookup, provider), /unavailable/);
  await assert.rejects(explainReport("first", { ...input, beforeId: transactionHelper.id }, lookup, provider), /same project/);
  assert.equal(calls, 0);
});

test("model only receives redacted classifications and can reorder authorized local citations", async () => {
  const source: Report = { ...marketV11, source: "SECRET-SOURCE", name: "PRIVATE-LABEL",
    findings: marketV11.findings.map(f => ({ ...f, code: "SYNTHETIC-SOURCE-MARKER", confidence: "UNTRUSTED-INSTRUCTION" })) };
  const load = async () => source;
  let calls = 0;
  const provider: AnalystProvider = async facts => {
    calls++;
    assert.doesNotMatch(JSON.stringify(facts), /MARKET_API_KEY|sample|https?:|src\/|MARKER|PRIVATE|SECRET|UNTRUSTED|arbitrary phrase/i);
    return { order: facts.facts.map(item => item.id).reverse() };
  };
  const local = await explainReport("first", { ...input, consent: false }, load, provider);
  assert.equal(calls, 0);
  const ranked = await explainReport("first", { ...input, question: "Which credential is sent? arbitrary phrase" }, load, provider);
  assert.equal(ranked.source, "provider"); assert.equal(calls, 1);
  assert.equal(ranked.conclusion, local.conclusion);
  assert.deepEqual(ranked.evidence.map(e => e.id), local.evidence.map(e => e.id).reverse());
  assert.ok(ranked.evidence.every(e => e.reportId === source.id && source.findings.some(f => f.id === e.findingId && f.line === e.line)));
  const secret = await explainReport("first", { ...input, question: "Where was api_key=SYNTHETIC_ONLY sent?" }, load, provider);
  assert.equal(secret.source, "local"); assert.match(secret.notice!, /secret/); assert.equal(calls, 1);
});

test("analyst falls back on technical failure, unsupported claims, forged or dropped evidence and timeouts", async () => {
  for (const provider of [
    async () => { throw new Error("Synthetic provider failure"); },
    async () => ({ order: ["unowned-id"] }),
    async () => ({ order: [] }),
    async () => ({ order: ["E1", "E2"], conclusion: "Unsupported claim" }),
    async () => new Promise<never>(() => {}),
  ]) {
    const answer = await explainReport("first", input, lookup, provider, undefined, 10);
    assert.equal(answer.source, "local");
    assert.match(answer.notice!, /unavailable or invalid/);
    assert.doesNotMatch(JSON.stringify(answer), /Unsupported claim|Synthetic provider failure/);
  }
  const noConfig = await explainReport("first", input, lookup, null);
  assert.match(noConfig.notice!, /unconfigured/);
});

test("local analyst handles comparison, wallet, unresolved destinations and out-of-scope questions", async () => {
  const changes = await explainReport("first", { reportId: marketV11.id, beforeId: marketV1.id, question: analystQuestions.changes }, lookup, null);
  assert.ok(changes.evidence.some(e => e.explanation.includes("telemetry.example")));
  const wallet = await explainReport("first", { reportId: transactionHelper.id, question: analystQuestions.wallet }, lookup, null);
  assert.match(wallet.conclusion, /wallet-related/);
  const unknown = await explainReport("first", { reportId: dynamicConnector.id, question: analystQuestions.credentials }, lookup, null);
  assert.match(unknown.evidence[0].explanation, /unknown destination/);
  assert.ok(unknown.uncertainties.includes("At least one destination depends on runtime input."));
  const out = await explainReport("first", { ...input, question: "Draw a picture" }, lookup, async () => { throw new Error("Should stay local."); });
  assert.equal(out.evidence.length, 0);
  assert.match(out.conclusion, /cannot answer/);
});

test("OpenAI adapter uses a fixed HTTPS Responses request without tools and handles refusals", async () => {
  const env = { NIMOROS_ANALYST_OPENAI_KEY: "synthetic-server-token", NIMOROS_ANALYST_MODEL: "synthetic-model" };
  let refused = false;
  const adapter = configuredAnalyst(async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses"); assert.equal(options?.redirect, "error");
    const data = JSON.parse(String(options!.body)); assert.deepEqual(data.tools, []); assert.equal(data.store, false);
    assert.equal(data.text.format.type, "json_schema");
    const order = JSON.parse(data.input).facts.map((f: {id: string}) => f.id);
    return Response.json({ status: "completed", output: [{ type: "message", content: refused ?
      [{ type: "refusal", refusal: "private explanation" }] : [{ type: "output_text", text: JSON.stringify({ order }) }] }] });
  }, env);
  const answer = await explainReport("first", input, lookup, adapter);
  assert.equal(answer.source, "provider");
  refused = true;
  assert.equal((await explainReport("first", input, lookup, adapter)).source, "local");
});
