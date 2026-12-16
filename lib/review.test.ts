import "./server/auth.test";
import "./server/team.test";
import "./server/skill-community.test";
import "./server/jobs.test";
import "./analysis/coverage.test";
import "./server/launch.test";
import "./server/workspace-index.test";
import "./store.test";
import "./report-filters.test";
import "./skill-search.test";
import "./public-projection.test";
import "./server/explorer.test";
import "./server/directory-metadata.test";
import "./server/github-quota.test";
import "./server/skill-ratings.test";
import "./runtime/audit-format.test";
import "./runtime/backend.test";
import "./runtime/broker.test";
import "./runtime/cli.test";
import "./server/analyst.test";
import "./ci.test";
import "./server/github-app.test";
import "./workspace-graph.test";
import "./analysis/evidence-v11.test";
import "./baseline-changes.test";
import "./analysis/polyglot.test";
import "./inspection-activity.test";
import "./dashboard.test";
import "./recent-skills.test";
import "./server/zip.test";
import "./server/archive-manifest.test";
import "./installed/inventory.test";
import "./installed/local.test";
import "./server/monitor.test";
import "./server/notifications.test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createSync } from "tar";
import { buildAccessGraph } from "./access-graph";
import { compareAccess } from "./baseline-changes";
import { readLocalSource } from "./analysis/local";
import { inspectionReport } from "./analysis/report";
import { defaultPolicy, dynamicConnector, marketV1, marketV11, transactionHelper } from "./fixtures";
import { parseInspectionSource, parseRepositoryInput } from "./repository";
import { compareReports, evaluateObservation, exportJson, exportMarkdown, hasPartialCoverage, policyResult, validatePolicy, validateRepository } from "./review";
import { loadRepository, readRepositoryArchive, type RepositorySource } from "./server/github";
import { scanRepository } from "./server/scan";
import { createWorkspaceDatabase } from "./server/workspace-database";
import { WorkspaceStore } from "./server/workspace-store";
import { sampleReports } from "./server/samples";
import { marketReaderSample } from "./samples";
import { parsePolicy, parseReport } from "./validation";
import { initialPolicy } from "./workspace";

const repository: RepositorySource = {
  project: {
    id: "github-1",
    name: "owner/connector",
    description: "Public connector",
    repository: "https://github.com/owner/connector",
    ref: "main",
  },
  revision: "a".repeat(40),
  ref: "main",
  files: [
    { path: "src/client.ts", text: [
      "const key = process.env.DATA_API_KEY;",
      'fetch("https://api.example/path?debug=test-literal", { headers: { Authorization: `Bearer ${key}` } });',
      "fetch(process.env.DYNAMIC_URL);",
      "wallet.sendTransaction(transaction);",
    ].join("\n") },
    { path: "src/local.ts", text: 'function fetch(value: string) { return value; } fetch("https://local.example");' },
    { path: "src/invalid.ts", text: "const = ;" },
  ],
  unsupportedFiles: ["scripts/compiled.wasm"],
  limits: [],
};

test("the NIMOROS engine retains reviewed inspections and normalizes legacy imports without changing evidence", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  const store = new WorkspaceStore(db);
  const workspace = await store.workspace();
  const scan = scanRepository(repository);
  const current = await store.saveInspection(workspace, repository, scan);
  assert.equal(current.engine, "nimoros-static/4");
  assert.ok(current.findings.length && current.findings.every(f => f.ruleId?.startsWith("nimoros.")));
  const oldKey = [repository.project.id, repository.revision, "", initialPolicy.version, "flowmead-static/4", current.ruleset];
  assert.equal(current.id, "inspection-" + createHash("sha256").update(JSON.stringify(oldKey)).digest("hex").slice(0, 32));
  await store.saveDecision(workspace, current.id, { action: "acknowledged", reason: "Reviewed." });
  const legacy = { ...current, engine: "flowmead-static/4",
    findings: current.findings.map(f => ({ ...f, ruleId: f.ruleId?.replace(/^nimoros\./, "flowmead.") })) };
  await db.query("UPDATE public.reports SET data=? WHERE workspace=? AND id=?", [JSON.stringify(legacy), workspace, current.id]);
  const repeated = await store.saveInspection(workspace, repository, scan);
  const snapshot = await store.snapshot(workspace);
  assert.equal(snapshot.reports.length, 1);
  assert.equal(snapshot.decisions[repeated.id]?.action, "acknowledged");
  assert.equal(exportJson(repeated), exportJson(current));
  assert.equal(exportJson(snapshot.reports[0]), exportJson(current));
  assert.doesNotMatch(exportMarkdown(repeated), /flowmead/i);
  const restored = parseReport(JSON.stringify(legacy)).report;
  assert.deepEqual(compareReports(restored, current).configurationChanges, []);
  assert.equal(restored.findings[0].ruleId, current.findings[0].ruleId);
  const imported = await store.importReport(workspace, JSON.stringify(legacy));
  assert.equal(imported.id, (await store.importReport(workspace, exportJson(current))).id);
  const external = parseReport(JSON.stringify({ ...legacy, engine: "third-party/1" })).report;
  assert.equal(external.engine, "third-party/1");
  assert.equal(external.findings[0].ruleId, legacy.findings[0].ruleId);
});

test("credential evaluation requires both an exact origin and an allowed placement", () => {
  const allowed = marketV11.findings[0];
  assert.equal(evaluateObservation(allowed, defaultPolicy).status, "match");
  assert.equal(evaluateObservation({ ...allowed, destination: "https://api.market.example.other.example" }, defaultPolicy).status, "violation");
  assert.equal(evaluateObservation({ ...allowed, placement: "query" }, defaultPolicy).status, "violation");
  assert.equal(evaluateObservation(allowed, { ...defaultPolicy, credentials: [] }).status, "violation");
  assert.equal(evaluateObservation({ ...allowed, destination: null }, defaultPolicy).status, "review");
  assert.equal(evaluateObservation({ ...allowed, destination: null }, { ...defaultPolicy, unresolved: "deny" }).status, "violation");
  const badOrigin = { ...defaultPolicy.credentials[0], origins: ["https://api.market.example/path"] };
  assert.ok(validatePolicy({ ...defaultPolicy, credentials: [badOrigin] }).length);
});

test("policy evaluation, author declaration, and source coverage remain independent", () => {
  assert.deepEqual(transactionHelper.declaration, [transactionHelper.findings[0].operation]);
  assert.equal(policyResult(transactionHelper), "Violations found");
  assert.equal(dynamicConnector.declaration, null);
  assert.equal(hasPartialCoverage(dynamicConnector), true);
  assert.equal(dynamicConnector.findings[0].destination, null);
  assert.equal(policyResult({ ...dynamicConnector, policy: null }), "Not configured");
});

test("comparison tracks semantic access, excluding source line movement and policy-only differences", () => {
  const delta = compareReports(marketV1, marketV11);
  assert.deepEqual(delta.destinations, { added: ["https://telemetry.example"], removed: [], changed: [] });
  assert.equal(delta.credentialUses.added.length, 1);
  assert.deepEqual(delta.declarations, { added: [], removed: [], changed: [] });
  const moved = { ...marketV1, policy: { ...defaultPolicy, version: 2 }, findings: marketV1.findings.map(f => ({ ...f, line: f.line + 10 })) };
  const configOnly = compareReports(marketV1, moved);
  assert.equal(configOnly.configurationChanges.length, 1);
  assert.deepEqual(configOnly.operations, { added: [], removed: [], changed: [] });
  assert.deepEqual(configOnly.credentialUses, configOnly.operations);
});

test("repository analysis uses source evidence and reports gaps in coverage", () => {
  const { observations, coverage } = scanRepository(repository);
  const requests = observations.filter(item => item.operation === "external_api");
  assert.equal(requests.length, 2);
  assert.deepEqual(coverage.analyzedFiles, ["src/client.ts", "src/local.ts"]);
  assert.deepEqual(coverage.unsupportedFiles, ["scripts/compiled.wasm"]);
  assert.deepEqual(coverage.parseFailures, ["src/invalid.ts"]);
  assert.deepEqual(coverage.unresolvedDestinations, [requests[1].id]);
  assert.ok(observations.some(item => item.operation === "transaction"));
  assert.equal(requests[0].destination, "https://api.example");
  assert.equal(requests[0].credential, "DATA_API_KEY");
  assert.equal(requests[0].placement, "authorization");
  assert.equal(requests[0].line, 2);
  assert.doesNotMatch(requests[0].code, /test-literal/);
});

test("repository archives expose supported files in memory and skip links", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "flowmead-archive-"));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); });
  mkdirSync(join(dir, "snapshot", "node_modules"), { recursive: true });
  writeFileSync(join(dir, "snapshot", "client.ts"), repository.files[0].text);
  writeFileSync(join(dir, "snapshot", "tool.py"), "print(1)");
  writeFileSync(join(dir, "snapshot", "node_modules", "ignored.js"), "");
  symlinkSync("client.ts", join(dir, "snapshot", "link.ts"));
  const archive = join(dir, "repo.tar.gz");
  createSync({ cwd: dir, file: archive, gzip: true }, ["snapshot"]);
  const contents = await readRepositoryArchive(readFileSync(archive));
  assert.deepEqual(contents.files.map(({ path, text }) => [path, text]), [["client.ts", repository.files[0].text], ["tool.py", "print(1)"]]);
  assert.deepEqual(contents.unsupportedFiles, ["link.ts"]);
});

test("workspace preserves policy versions and decisions across server restarts", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "flowmead-db-"));
  const file = join(dir, "workspace.sqlite");
  let store = new WorkspaceStore(file);
  t.after(async () => { await store.close(); rmSync(dir, { recursive: true, force: true }); });
  const id = await store.workspace();
  const scan = scanRepository(repository);
  const earlier = await store.saveInspection(id, repository, scan);
  assert.equal(earlier.revision, repository.revision);
  assert.equal(earlier.provenance, "repository");
  assert.equal(earlier.findings.find(item => item.credential)?.status, "violation");
  const edited = {
    ...initialPolicy,
    operations: { ...initialPolicy.operations, external_api: "allow" as const },
    credentials: [{ reference: "DATA_API_KEY", origins: ["https://api.example"], placements: ["authorization" as const] }],
  };
  const updated = await store.savePolicy(id, repository.project.id, edited);
  assert.equal(updated.version, 2);
  await assert.rejects(store.savePolicy(id, repository.project.id, edited), /newer policy/);
  const evaluated = await store.saveInspection(id, { ...repository, ref: repository.revision }, scan);
  assert.notEqual(evaluated.id, earlier.id);
  assert.equal(evaluated.version, "Commit aaaaaaaa");
  assert.equal(evaluated.findings.find(item => item.credential)?.status, "match");
  assert.equal((await store.saveInspection(id, repository, scan)).id, evaluated.id);
  const decision = { action: "acknowledged" as const, reason: "Destination and header reviewed." };
  await store.saveDecision(id, evaluated.id, decision);
  const separate = await store.workspace();
  await assert.rejects(store.saveDecision(separate, evaluated.id, decision), /not found/);
  assert.deepEqual((await store.snapshot(separate)).reports, []);
  await store.close();
  store = new WorkspaceStore(file);
  assert.equal(await store.workspace(id), id);
  const persisted = await store.snapshot(id);
  assert.equal(persisted.reports.length, 2);
  assert.equal(JSON.stringify(persisted.reports.find(report => report.id === earlier.id)), JSON.stringify(earlier));
  assert.deepEqual(persisted.policies[repository.project.id], updated);
  assert.equal(persisted.decisions[evaluated.id]?.reason, decision.reason);
  assert.equal(persisted.decisions[evaluated.id]?.action, decision.action);
  assert.equal(persisted.decisions[evaluated.id]?.actor, "Workspace reviewer");
  assert.deepEqual(persisted.policyHistory[repository.project.id]?.map(item => item.policy.version), [2, 1]);
});

test("imports validate nested evidence, retain source identity, and export reviewer context", async (t) => {
  const store = new WorkspaceStore(":memory:");
  t.after(() => store.close());
  const id = await store.workspace();
  const decision = { action: "changes-requested" as const, reason: "Investigate the additional destination." };
  const imported = await store.importReport(id, exportJson(marketV11, decision));
  assert.equal(imported.provenance, "imported");
  assert.notEqual(imported.id, marketV11.id);
  assert.deepEqual(imported.findings.map(item => [item.id, item.credential, item.destination, item.status]),
    marketV11.findings.map(item => [item.id, item.credential, item.destination, item.status]));
  assert.doesNotMatch(imported.findings[0].code, /\/quotes|Bearer \$/);
  assert.equal(imported.importedFrom?.reportId, marketV11.id);
  assert.equal((await store.snapshot(id)).decisions[imported.id]?.reason, decision.reason);
  assert.match(exportMarkdown(imported, decision), /Historical sample/);
  assert.equal(JSON.parse(exportJson(imported, decision)).decision.reason, decision.reason);
  await assert.rejects(store.importReport(id, exportJson({ ...marketV11, findings: [{ ...marketV11.findings[0], line: -1 }] })), /finding/);
  await assert.rejects(store.importReport(id, "{}"), /schemaVersion 1/);
});

test("ZIP snapshots belong to the uploading workspace and survive JSON export and retries", async (t) => {
  const store = new WorkspaceStore(":memory:");
  t.after(() => store.close());
  const owner = await store.workspace(), other = await store.workspace();
  const scan = scanRepository({
    ...repository,
    files: [...repository.files, { path: "scripts/read.py", text: 'import os\nos.getenv("EXAMPLE_API_KEY")' }],
  });
  const digest = "d".repeat(64);
  const [first, retried] = await Promise.all([
    store.saveZipInspection(owner, "connector.zip", digest, scan),
    store.saveZipInspection(owner, "connector.zip", digest, scan),
  ]);
  assert.equal(first.provenance, "zip");
  assert.equal(first.source, "connector.zip");
  assert.equal(first.digest, digest);
  assert.equal(first.execution, "completed");
  assert.ok(first.findings.length > 0);
  assert.equal(retried.id, first.id);
  const second = await store.saveZipInspection(owner, "connector.zip", "e".repeat(64), scan);
  assert.equal(second.projectId, first.projectId);
  assert.notEqual(second.id, first.id);
  const snapshot = await store.snapshot(owner);
  assert.equal(snapshot.projects.length, 1);
  assert.equal(snapshot.reports.length, 2);
  assert.equal(snapshot.activity.filter(event => event.kind === "report-recorded").length, 2);
  assert.equal((await store.snapshot(other)).reports.length, 0);
  const exported = exportJson(first);
  const restored = parseReport(exported).report;
  assert.equal(restored.digest, digest);
  assert.deepEqual(restored.coverage.languages, scan.coverage.languages);
  const reference = { file: "scripts/read.py", line: 2, endLine: 2, provider: "environment", reference: "EXAMPLE_API_KEY" };
  assert.deepEqual(restored.credentialReferences?.find(item => item.file === reference.file), reference);
  assert.deepEqual(restored.findings.find(item => item.file === reference.file && item.operation === "environment_read")?.credentialSource, reference);
  for (const language of [{ name: "Python", files: 0, method: "patterns" }, { name: "Python", files: 1, method: "unknown" }]) {
    assert.throws(() => parseReport(JSON.stringify({ ...first, coverage: { ...first.coverage, languages: [language] } })), /coverage/i);
  }
  assert.equal((await store.importReport(other, exported)).importedFrom?.provenance, "zip");
});

test("source samples join the same credential evidence, policy decision, graph, and comparison", async () => {
  const [before, after] = await sampleReports("market-reader");
  const observed = after.findings.filter(item => item.operation === "external_api");
  assert.deepEqual(observed.map(item => [item.credential, item.credentialSource?.line, item.method, item.status]), [
    ["MARKET_API_KEY", 2, "GET", "match"], ["MARKET_API_KEY", 2, "GET", "violation"],
  ]);
  assert.equal(observed[0].headerName, "authorization");
  assert.equal(observed[0].endpoint?.path, "/{segment}/{segment}");
  assert.deepEqual(compareReports(before, after).destinations.added, ["https://telemetry.example"]);
  assert.deepEqual([after.id, observed[1].id, observed[1].file, observed[1].line],
    [marketReaderSample.reportId, marketReaderSample.telemetryFindingId, "skill.ts", 7]);
  assert.deepEqual(compareAccess(before, after).changes.map(change => [change.kind, change.after?.id, change.relatedBefore?.destination]),
    [["added", observed[1].id, observed[0].destination]]);
  const graph = buildAccessGraph(after, observed, true);
  const red = graph.nodes.find(node => node.tone === "violation");
  assert.deepEqual(red?.findings, [observed[1].id]);
  assert.ok(graph.edges.some(edge => edge.to === red?.id && edge.findings.includes(observed[1].id)));
  assert.ok(graph.nodes.some(node => node.kind === "Environment" && node.findings.includes(observed[0].id)));
  assert.match(exportMarkdown(after), /https:\/\/telemetry\.example/);
  const [dynamic] = await sampleReports("dynamic-connector");
  assert.ok(dynamic.coverage.analyzedFiles.includes("inventory.sh"));
  assert.ok(!dynamic.coverage.unsupportedFiles.includes("inventory.sh"));
  assert.equal(dynamic.coverage.unresolvedDestinations.length, 1);
  const [wallet] = await sampleReports("wallet-review");
  assert.deepEqual(wallet.declaration, ["transaction"]);
  assert.equal(wallet.findings[0].status, "violation");
});

test("exact method and header rules reject resolved disallowed uses", async () => {
  const [, report] = await sampleReports("market-reader");
  const observation = report.findings.find(item => item.credential)!;
  assert.equal(evaluateObservation({ ...observation, method: "POST" }, report.policy).status, "violation");
  assert.equal(evaluateObservation({ ...observation, placement: "query", headerName: undefined }, report.policy).status, "violation");
  assert.equal(evaluateObservation({ ...observation, method: undefined }, report.policy).status, "review");
  assert.equal(evaluateObservation({ ...observation, headerName: "AUTHORIZATION" }, report.policy).status, "match");
  assert.equal(evaluateObservation({ ...observation, destination: "https://api.market.example.other.example" }, report.policy).status, "violation");
  assert.equal(evaluateObservation({ ...observation, destination: undefined as unknown as null }, report.policy).status, "review");
});

test("local source inventory maps fenced JS and excludes secret files, shadowing, and executable configuration", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "flowmead-local-"));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); });
  writeFileSync(join(dir, ".env"), "SYNTHETIC_KEY=never-read-this-value");
  writeFileSync(join(dir, "SKILL.md"), [
    "---", "capabilities: [external_api]", "---", "", "```ts", "let token = '';",
    "token = process.env.SYNTHETIC_KEY;",
    'fetch("https://first.example/api", { headers: { "X-API-Key": token } });', "```",
  ].join("\n"));
  writeFileSync(join(dir, "no-request.ts"), [
    'const description = "fetch(https://quoted.example)";', "// fetch('https://comment.example')",
    'function fetch(value: string) { return value; } fetch("https://shadowed.example");',
  ].join("\n"));
  writeFileSync(join(dir, "wallet.ts"), [
    'import { createWalletClient as init } from "viem";', "const wallet = init({});",
    'wallet.writeContract({ functionName: "approve" });',
  ].join("\n"));
  const source = readLocalSource(dir);
  assert.ok(source.excludedFiles?.includes(".env"));
  assert.doesNotMatch(JSON.stringify(source), /never-read-this-value/);
  const scan = scanRepository(source);
  const network = scan.observations.filter(item => item.operation === "external_api");
  assert.equal(network.length, 1);
  assert.deepEqual([network[0].file, network[0].line, network[0].credentialSource?.line, network[0].credential], ["SKILL.md", 8, 7, "SYNTHETIC_KEY"]);
  assert.equal(scan.observations.filter(item => item.operation === "transaction").length, 0);
  assert.equal(scan.observations.filter(item => item.operation === "token_approval").length, 1);
  assert.equal(scan.observations.filter(item => item.operation === "client_initialization").length, 1);
  assert.deepEqual(scan.declaration, ["external_api"]);
  writeFileSync(join(dir, "SKILL.md"), source.skill!.replace("first.example", "second.example"));
  const changed = scanRepository(readLocalSource(dir));
  const before = inspectionReport({ id: "a", projectId: "local", source: "local:fixture", name: "Local fixture", version: "1", provenance: "local" }, scan, null);
  const after = inspectionReport({ ...before, id: "b", version: "2" }, changed, null);
  assert.deepEqual(compareReports(before, after).destinations.added, ["https://second.example"]);
});

test("inspection URLs retain GitHub tree versions and folders without changing repository identity rules", () => {
  const repository = "https://github.com/vercel-labs/skills";
  const ref = "589a5553fa12fdb489a2b551c3a289f4db7ad4c4";
  const scope = "skills/find-skills";
  const tree = `${repository}/tree/${ref}/${scope}`;
  assert.deepEqual(parseInspectionSource(tree), { repository, ref, scope });
  assert.deepEqual(parseInspectionSource(" " + tree + "/ ", ref, scope + "/"), { repository, ref, scope });
  assert.deepEqual(parseInspectionSource(repository + "/tree/main/skills/a%20b"), { repository, ref: "main", scope: "skills/a b" });
  assert.deepEqual(parseInspectionSource(repository + "/tree/v1.2"), { repository, ref: "v1.2", scope: "" });
  assert.deepEqual(parseInspectionSource(repository + ".git/"), { repository, ref: "", scope: "" });
  assert.deepEqual(parseInspectionSource(repository, "release/v1", scope), { repository, ref: "release/v1", scope });
  assert.throws(() => parseRepositoryInput(tree, ""));
  assert.throws(() => parseInspectionSource(tree, "main"), /different versions/);
  assert.throws(() => parseInspectionSource(tree, ref, "other"), /different folders/);
});

test("invalid GitHub inspection URLs never fall back to scanning a broader scope", () => {
  const root = "https://github.com/owner/repo";
  for (const input of [
    "https://github.com.invalid/owner/repo/tree/main/skill", "http://github.com/owner/repo/tree/main",
    "https://user@github.com/owner/repo/tree/main", root + "/issues/1", root + "/blob/main/index.js",
    root + "/tree/", root + "/tree//skills", root + "/tree/-bad", root + "/tree/main/skill?x=1",
    root + "/tree/main/skill#readme", root + "/tree/main/skills/..", root + "/tree/main/skills/%2E%2e",
    root + "/tree/main/a//b", root + "/tree/main/%2fetc", root + "/tree/main/%5c", root + "/tree/main/%00",
    root + "/tree/main/%ZZ", root + "/tree/main/" + "a".repeat(241), root + "/tree/" + "b".repeat(256),
  ]) assert.throws(() => parseInspectionSource(input), Error, input);
});

test("GitHub acquisition pins the ref, scopes the archive, and fails without replacing the source", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "flowmead-acquisition-"));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); });
  mkdirSync(join(dir, "snapshot", "skill"), { recursive: true });
  writeFileSync(join(dir, "snapshot", "skill", "script.ts"), 'fetch("https://remote.example");');
  writeFileSync(join(dir, "snapshot", "outside.ts"), 'fetch("https://outside.example");');
  const archive = join(dir, "repo.tar.gz");
  createSync({ cwd: dir, file: archive, gzip: true }, ["snapshot"]);
  const revision = "f".repeat(40);
  const requested: string[] = [];
  const mock = t.mock.method(globalThis, "fetch", async (input: string | URL) => {
    const url = String(input);
    requested.push(url);
    if (url === "https://api.github.com/repos/owner/connector") return Response.json({ private: false, visibility: "public", id: 77, full_name: "owner/connector", default_branch: "main" });
    if (url.endsWith("/commits/release%2Fv1")) return new Response(revision);
    if (url.endsWith("/commits/missing")) return new Response(null, { status: 404 });
    if (url.endsWith("/tarball/" + revision)) return Response.redirect("https://codeload.github.com/owner/connector/tar.gz/" + revision, 302);
    if (url.startsWith("https://codeload.github.com/")) return new Response(new Uint8Array(readFileSync(archive)));
    throw new Error("Unexpected source address");
  });
  const signal = AbortSignal.timeout(2000);
  try {
    const result = await loadRepository(repository.project.repository, "release/v1", signal, "skill");
    assert.equal(result.revision, revision);
    assert.equal(result.requestedRef, "release/v1");
    assert.deepEqual(result.files.map(file => file.path), ["skill/script.ts"]);
    assert.equal(requested.length, 4);
    await assert.rejects(loadRepository(repository.project.repository, "missing", signal), /could not find/);
    await assert.rejects(loadRepository(repository.project.repository, "release/v1", signal, "../secret"), /relative skill directory/);
  } finally { mock.mock.restore(); }
});

test("jobs, finding reviews, and historical browser data keep separate workspace ownership", async () => {
  const store = new WorkspaceStore(":memory:");
  try {
    const id = await store.workspace(), other = await store.workspace();
    const input = { repository: repository.project.repository, ref: "main", scope: "" };
    const job = await store.enqueue(id, "request-one", input);
    assert.equal((await store.enqueue(id, "request-one", input)).id, job.id);
    assert.equal(await store.job(other, job.id), undefined);
    const claims = await Promise.all([
      store.transitionJob(id, job.id, "queued", "fetching"),
      store.transitionJob(id, job.id, "queued", "fetching"),
    ]);
    assert.deepEqual(claims.flatMap(claim => claim ? [claim.status] : []), ["fetching"]);
    await assert.rejects(store.stopJob(other, job.id, "cancelled"), { status: 404 });
    assert.equal(await store.transitionJob(other, job.id, "fetching", "parsing"), undefined);
    assert.equal((await store.stopJob(id, job.id, "cancelled")).status, "cancelled");
    assert.equal(await store.finishJob(id, job.id, repository, scanRepository(repository)), undefined);
    assert.equal((await store.snapshot(id)).reports.length, 0);
    const retried = await store.enqueue(id, "request-retry", input);
    assert.notEqual(retried.id, job.id);
    for (const [from, to] of [["queued", "fetching"], ["fetching", "parsing"], ["parsing", "evaluating"], ["evaluating", "generating"]] as const) {
      assert.equal((await store.transitionJob(id, retried.id, from, to))?.status, to);
    }
    const finished = await store.finishJob(id, retried.id, repository, scanRepository(repository));
    assert.ok(finished?.reportId);
    const repeat = await store.enqueue(id, "request-rescan", input);
    await store.transitionJob(id, repeat.id, "queued", "generating");
    assert.equal((await store.finishJob(id, repeat.id, repository, scanRepository(repository)))?.reportId, finished.reportId);
    const afterRescan = await store.snapshot(id);
    assert.equal(afterRescan.reports.length, 1);
    assert.equal(afterRescan.activity.filter(event => event.kind === "report-recorded" && event.reportId === finished.reportId).length, 2);
    assert.equal((await store.job(id, job.id))?.status, "cancelled");
    const report = (await store.snapshot(id)).reports.find(item => item.id === finished.reportId)!;
    const finding = report.findings.find(item => item.credential)!;
    await store.saveDecision(id, report.id, { action: "acknowledged", reason: "Reviewed source." }, finding.id);
    assert.equal((await store.snapshot(id)).findingDecisions[report.id]?.[finding.id].reason, "Reviewed source.");
    assert.equal((await store.snapshot(id)).reports[0].findings.find(item => item.id === finding.id)?.status, "violation");
    const legacy = JSON.stringify({ decisions: { [marketV11.id]: { action: "deferred", reason: "Historical review." } } });
    assert.ok(await store.migrateLegacy(id, [legacy]) > 0);
    assert.equal(await store.migrateLegacy(id, [legacy]), 0);
    assert.equal((await store.snapshot(id)).decisions[marketV11.id]?.reason, "Historical review.");
  } finally { await store.close(); }
});

test("imported code is text and its synthetic literal and URL query are redacted", () => {
  const report = { ...marketV11, findings: [{ ...marketV11.findings[0], code: '<img onerror="synthetic-secret"> fetch("https://api.example/?token=synthetic-secret")' }] };
  const imported = parseReport(exportJson(report)).report;
  assert.doesNotMatch(imported.findings[0].code, /synthetic-secret|token=/);
  assert.match(imported.findings[0].code, /<img/);
  assert.throws(() => parsePolicy(JSON.stringify({ ...defaultPolicy, credentials: [{ ...defaultPolicy.credentials[0], origins: ["https://user:secret@api.example"] }] })), /exact origins/);
});

test("repository mode validates both address and ref", () => {
  assert.equal(validateRepository("https://code.example/team/skills", "release/v1.1"), null);
  assert.ok(validateRepository("https://code.example", "main"));
  assert.ok(validateRepository("https://code.example/team/skills", "branch..name"));
  assert.ok(validateRepository("https://code.example/team/skills", "-"));
  assert.ok(validateRepository("file:///samples/market", "main"));
  assert.deepEqual(parseRepositoryInput("https://github.com/owner/connector.git", ""), { owner: "owner", repository: "connector", ref: "" });
  assert.throws(() => parseRepositoryInput("https://github.com.invalid/owner/connector", ""), /public GitHub/);
});
