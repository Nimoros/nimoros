import assert from "node:assert/strict";
import { test } from "node:test";
import { marketV1, marketV11 } from "./fixtures";
import { refreshWorkspace, reviewService, reviewState, WorkspaceRequestError } from "./store";
import { monitoringState, mutateMonitoring } from "./use-monitoring";
import { emptyWorkspace } from "./workspace";

const index = (scope: string, revision = 0) => ({
  scope, workspace: { ...emptyWorkspace, revision }, reportKeys: [],
});

test("a workspace change clears private previews, local reviews and samples before the next page loads", async t => {
  const page = Promise.withResolvers<Response>();
  const loading = Promise.withResolvers<void>();
  let scope = "account";
  let sampleRequests = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("sample=")) {
      sampleRequests++;
      return Response.json({ reports: [marketV11] });
    }
    if (url.includes("view=reports")) {
      loading.resolve();
      return page.promise;
    }
    if (scope === "account") return Response.json(index(scope));
    return Response.json({ ...index(scope), reportKeys: [[marketV1.id, marketV1.createdAt]] });
  });
  await refreshWorkspace();
  const decision = { action: "acknowledged", reason: "Private review" };
  const finding = marketV1.findings[0].id;
  const preview = reviewService.openReport(JSON.stringify({ ...marketV1, decision, findingDecisions: { [finding]: decision } }));
  await reviewService.loadSamples("market-reader");
  await refreshWorkspace();
  const same = reviewState.getSnapshot();
  assert.equal(same.temporary.length, 2);
  assert.equal(same.localDecisions[preview.id].reason, decision.reason);
  assert.equal(same.localFindingDecisions[preview.id][finding].reason, decision.reason);

  scope = "guest";
  const refreshing = refreshWorkspace();
  await loading.promise;
  const next = reviewState.getSnapshot();
  assert.equal(next.status, "loading");
  assert.deepEqual(next.temporary, []);
  assert.deepEqual(next.localDecisions, {});
  assert.deepEqual(next.localFindingDecisions, {});
  page.resolve(Response.json({ reports: [marketV1] }));
  await refreshing;
  assert.equal(reviewState.getSnapshot().workspace.reports[0].id, marketV1.id);
  await reviewService.loadSamples("market-reader");
  assert.equal(sampleRequests, 2);
});

test("a pending sample from a prior workspace cannot repopulate previews or evict a new cache entry", async t => {
  const late = Promise.withResolvers<Response>();
  let scope = "samples-a";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (!url.includes("sample=")) return Response.json(index(scope));
    return scope === "samples-a" ? late.promise : Response.json({ reports: [marketV11] });
  });
  await refreshWorkspace();
  const pending = reviewService.loadSamples("market-reader");
  scope = "samples-b";
  await refreshWorkspace();
  const fresh = reviewService.loadSamples("market-reader");
  assert.notEqual(fresh, pending);
  await fresh;
  late.resolve(Response.json({ reports: [marketV1] }));
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(reviewService.loadSamples("market-reader"), fresh);
  assert.deepEqual(reviewState.getSnapshot().temporary.map(item => item.id), [marketV11.id]);
});

test("late mutations and errors cannot restore or invalidate a switched workspace, even after switching back", async t => {
  let scope = "write-a";
  const queue = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
  let writes = 0;
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) =>
    options.method === "POST" ? queue[writes++].promise : Response.json(index(scope)));
  await refreshWorkspace();
  const save = () => reviewService.saveSettings(emptyWorkspace.settings);
  const first = save(), second = save(), third = save();
  scope = "write-b";
  await refreshWorkspace();
  queue[0].resolve(Response.json(index("write-a", 99)));
  queue[1].resolve(Response.json({ error: "Expired" }, { status: 401 }));
  await assert.rejects(first, { name: "AbortError" });
  await assert.rejects(second, { name: "AbortError" });
  assert.equal(reviewState.getSnapshot().scope, "write-b");
  assert.equal(reviewState.getSnapshot().status, "ready");
  scope = "write-a";
  await refreshWorkspace();
  queue[2].resolve(Response.json(index(scope, 100)));
  await assert.rejects(third, { name: "AbortError" });
  assert.equal(reviewState.getSnapshot().workspace.revision, 0);
});

test("session expiry during pagination drops the old refresh and starts a fresh guest request", async t => {
  const oldPage = Promise.withResolvers<Response>();
  const pageStarted = Promise.withResolvers<void>();
  const guest = Promise.withResolvers<Response>();
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    if (options.method === "POST") return Response.json({ error: "Expired" }, { status: 401 });
    if (url.includes("view=reports")) {
      pageStarted.resolve();
      return oldPage.promise;
    }
    reads++;
    if (reads === 1) return Response.json(index("expiring"));
    if (reads === 2) return Response.json({ ...index("expiring", 1), reportKeys: [[marketV1.id, marketV1.createdAt]] });
    return guest.promise;
  });
  await refreshWorkspace();
  reviewService.openReport(JSON.stringify(marketV1));
  const previous = refreshWorkspace();
  await pageStarted.promise;
  await assert.rejects(reviewService.saveSettings(emptyWorkspace.settings), { status: 401 });
  assert.equal(reads, 3);
  assert.equal(reviewState.getSnapshot().scope, "");
  assert.deepEqual(reviewState.getSnapshot().temporary, []);
  const replacement = refreshWorkspace();
  oldPage.resolve(Response.json({ reports: [marketV1] }));
  await previous;
  assert.equal(reviewState.getSnapshot().status, "loading");
  assert.equal(refreshWorkspace(), replacement);
  guest.resolve(Response.json(index("new-guest")));
  await replacement;
  assert.equal(reviewState.getSnapshot().scope, "new-guest");
  assert.deepEqual(reviewState.getSnapshot().workspace.reports, []);
});

test("a 401 on a report page clears the previous view even when the index request succeeded", async t => {
  let paged = false;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("view=reports")) return new Response("", { status: 401 });
    return Response.json(paged ? { ...index("account", 2), reportKeys: [[marketV1.id, marketV1.createdAt]] } : index("account", 1));
  });
  await refreshWorkspace();
  reviewService.openReport(JSON.stringify(marketV1));
  paged = true;
  await refreshWorkspace();
  const state = reviewState.getSnapshot();
  assert.equal(state.status, "error");
  assert.equal(state.scope, "");
  assert.deepEqual(state.temporary, []);
  assert.deepEqual(state.workspace.reports, []);
});

test("report pagination retries a changed index without resubmitting the mutation", async t => {
  let writes = 0;
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    if (url.includes("view=reports")) return Response.json({}, { status: 409 });
    if (options.method === "POST") {
      writes++;
      return Response.json({ ...index("pagination", 1), result: emptyWorkspace.settings, reportKeys: [[marketV1.id, marketV1.createdAt]] });
    }
    return Response.json(index("pagination", writes ? 2 : 0));
  });
  await refreshWorkspace();
  assert.deepEqual(await reviewService.saveSettings(emptyWorkspace.settings), emptyWorkspace.settings);
  assert.equal(writes, 1);
  assert.equal(reviewState.getSnapshot().workspace.revision, 2);
});

test("job polling passes the abort signal and preserves the HTTP status for JSON and non-JSON errors", async t => {
  const { signal } = new AbortController();
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(options.signal, signal);
    return url.includes("missing") ? Response.json({ error: "Job missing" }, { status: 404 }) : new Response("", { status: 401 });
  });
  await assert.rejects(reviewService.getJob("missing", signal), error =>
    error instanceof WorkspaceRequestError && error.status === 404 && error.message === "Job missing");
  await assert.rejects(reviewService.getJob("expired", signal), error =>
    error instanceof WorkspaceRequestError && error.status === 401);
});

test("monitoring drops a late write and allows updates in the new workspace while it is still pending", async t => {
  const late = Promise.withResolvers<Response>();
  let scope = "monitor-a";
  const data = (id: string) => ({ alerts: [{ id }], watches: [] });
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    if (url.includes("/api/workspace")) return Response.json(index(scope));
    if (options.method === "POST" && scope === "monitor-a") return late.promise;
    return Response.json(data(scope));
  });
  await refreshWorkspace();
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    addEventListener() {}, removeEventListener() {}, setInterval() { return 1; }, clearInterval() {},
  } });
  const unsubscribe = monitoringState.subscribe(() => {});
  t.after(() => {
    unsubscribe();
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  });
  await refreshWorkspace();
  const old = mutateMonitoring({ action: "read" });
  scope = "monitor-b";
  await refreshWorkspace();
  await mutateMonitoring({ action: "read" });
  late.resolve(Response.json(data("monitor-a")));
  await assert.rejects(old, { name: "AbortError" });
  assert.equal(monitoringState.getSnapshot().data?.alerts[0].id, "monitor-b");
});
