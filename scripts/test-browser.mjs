import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { create } from "tar";
import { seedBrowserWorkspace, checkFixtureWatchAndPairInventory } from "./browser-fixture.mjs";
import { verifyInstalledHttp } from "./test-installed-http.mjs";
import { verifyRuntimeViewer } from "./test-runtime-viewer.mjs";

const chromePath = [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"].find(path => path && existsSync(path));
if (!chromePath) throw new Error("Set CHROME_BIN to an installed Chrome or Chromium executable.");
if (!existsSync(".next/BUILD_ID")) throw new Error("Build the app with npm run build before running the browser check.");

const directory = await mkdtemp(join(tmpdir(), "nimoros-browser-"));
const env = { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
  DATABASE_URL: "", DIRECT_URL: "", NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  NEXT_PUBLIC_SUPABASE_PUBLISABLE_KEY: "", GITHUB_TOKEN: "", NIMOROS_NOTIFICATION_KEY: "", FLOWMEAD_DB_PATH: join(directory, "workspace.sqlite"),
  NIMOROS_GITHUB_APP_ID: "", NIMOROS_GITHUB_APP_SLUG: "", NIMOROS_GITHUB_PRIVATE_KEY: "", NIMOROS_GITHUB_WEBHOOK_SECRET: "",
  NIMOROS_ANALYST_OPENAI_KEY: "", NIMOROS_ANALYST_MODEL: "",
  NIMOROS_STATE_DIR: join(directory, "state") };

async function until(label, probe, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const result = await probe();
    if (result) return result;
    await delay(80);
  }
  throw new Error("Timed out waiting for " + label);
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const done = once(child, "exit");
  child.kill();
  const timer = setTimeout(() => child.kill("SIGKILL"), 4000);
  try { await done; } finally { clearTimeout(timer); }
}

// DevTools uses two anonymous pipes attached only to this disposable browser.
function connect(child) {
  const pending = new Map();
  const exceptions = [];
  let buffer = "", id = 0;
  child.stdio[4].setEncoding("utf8");
  child.stdio[4].on("data", chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) !== -1) {
      const json = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      if (!json) continue;
      const event = JSON.parse(json);
      if (event.method === "Runtime.exceptionThrown") exceptions.push(event.params.exceptionDetails.text);
      const waiter = pending.get(event.id);
      if (!waiter) continue;
      pending.delete(event.id);
      if (event.error) waiter.reject(new Error(event.error.message)); else waiter.resolve(event.result);
    }
  });
  child.on("exit", () => {
    for (const waiter of pending.values()) waiter.reject(new Error("Disposable browser closed."));
    pending.clear();
  });
  async function send(method, params = {}, sessionId) {
    const request = ++id;
    const result = new Promise((resolve, reject) => pending.set(request, { resolve, reject }));
    child.stdio[3].write(JSON.stringify({ id: request, method, params, sessionId }) + "\0");
    const timer = setTimeout(() => {
      pending.get(request)?.reject(new Error("Browser command timed out: " + method));
      pending.delete(request);
    }, 10000);
    try { return await result; } finally { clearTimeout(timer); }
  }
  return { send, exceptions };
}

let server, chrome;
try {
  const file = join(directory, "inventory.json");
  const skill = join(directory, "market-reader");
  await cp("samples/market-reader/v1.1", skill, { recursive: true });
  execFileSync(process.execPath, ["bin/flowmead.mjs", "scan", "--path", skill,
    "--policy", "samples/market-reader/policy.json", "--json", "--out", file], { env });
  const inventory = JSON.parse(await readFile(file, "utf8"));
  assert.equal(inventory.skills.length, 1);
  assert.ok(inventory.skills[0].findings.length);
  const invalid = join(directory, "invalid.json");
  await writeFile(invalid, "{}");

  for (const [version, file] of [["v1", "v1.tgz"], ["v1.1", "v11.tgz"]]) {
    await create({ cwd: "samples/market-reader", gzip: true, file: join(directory, file) }, [version]);
  }
  // Next prints the actual ephemeral port after it owns the listening socket.
  server = spawn(process.execPath, ["--import", "./scripts/browser-fixture-provider.mjs", "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "0"],
    { env: { ...env, NIMOROS_BROWSER_FIXTURES: directory }, stdio: ["ignore", "pipe", "pipe"] });
  let origin;
  server.stdout.on("data", chunk => {
    const local = /http:\/\/127\.0\.0\.1:(\d+)/.exec(String(chunk));
    if (local && Number(local[1]) > 0) origin = "http://127.0.0.1:" + local[1];
  });
  server.stderr.resume();
  await until("isolated production server", async () => {
    if (server.exitCode !== null) throw new Error("Isolated server exited with code " + server.exitCode);
    return origin && (await fetch(origin + "/app/installed").catch(() => null))?.ok;
  });

  await verifyInstalledHttp(origin);
  const seed = await seedBrowserWorkspace(env.FLOWMEAD_DB_PATH);
  chrome = spawn(chromePath, ["--headless", "--remote-debugging-pipe", "--disable-background-networking",
    "--disable-component-update", "--disable-sync", "--disable-breakpad", "--no-first-run", "--no-default-browser-check",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", "--user-data-dir=" + join(directory, "chrome"), "about:blank"],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const { send, exceptions } = connect(chrome);
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const call = (method, params) => send(method, params, sessionId);
  for (const domain of ["Page", "Runtime", "DOM", "Network"]) await call(domain + ".enable");
  await call("Network.setCookie", { name: "flowmead_workspace", value: seed.workspace, url: origin, path: "/", httpOnly: true, sameSite: "Lax" });
  await call("Page.bringToFront");
  await call("Emulation.setFocusEmulationEnabled", { enabled: true });
  async function evaluate(expression) {
    const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  async function go(route) {
    const navigation = await call("Page.navigate", { url: origin + route });
    assert.equal(navigation.errorText, undefined, "Could not load " + route + ": " + navigation.errorText);
  }
  async function visible(text) {
    try { await until(text, () => evaluate("document.body?.innerText.includes(" + JSON.stringify(text) + ")")); }
    catch (error) {
      const content = await evaluate("document.body?.innerText.slice(0,700)");
      throw new Error(error.message + "; page showed: " + content);
    }
  }
  const button = text => "[...document.querySelectorAll('button')].find(b => b.innerText.trim() === " + JSON.stringify(text) + ")";
  const click = text => evaluate(button(text) + ".click()");
  const widths = { desktop: 1280, mobile: 390 };
  async function viewport(width) {
    await call("Emulation.setDeviceMetricsOverride", { width, height: 850, deviceScaleFactor: 1, mobile: width < 600 });
  }
  async function fits() {
    assert.ok(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Document overflows horizontally");
  }
  async function upload(path) {
    const { root } = await call("DOM.getDocument");
    const { nodeId } = await call("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[type="file"]' });
    await call("DOM.setFileInputFiles", { nodeId, files: [resolve(path)] });
  }
  async function offline(enabled) {
    await call("Network.emulateNetworkConditions", { offline: enabled, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  }
  async function enter() {
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    await call("Input.dispatchKeyEvent", { ...key, type: "keyDown", text: "\r", unmodifiedText: "\r" });
    await call("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  }

  await viewport(widths.desktop);
  await go("/app");
  await visible("Recent skills");
  await visible("0 active watches");
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.ws-metric-value strong')].map(el => el.innerText)"),
    ["1", String(seed.after.findings.filter(item => item.status === "violation").length),
      String(seed.after.findings.filter(item => item.status === "violation" || item.status === "review").length), "0"]);
  await evaluate("[...document.querySelectorAll('.ws-metric')].find(item => item.innerText.includes('Policy violations')).click()");
  await until("overview violation filter", () => evaluate("document.querySelector('#review-queue select')?.value === 'violations'"));
  await click("30d");
  await evaluate("const metric = document.querySelector('select[aria-label=\"Activity metric\"]'); metric.value='credentials'; metric.dispatchEvent(new Event('change',{bubbles:true}));");
  await visible("Credential uses flagged for review");
  await evaluate("document.querySelector('.ws-insights summary').click()");
  await visible("Optional AI ranking");
  await click("Rank evidence with OpenAI");
  await visible("optional model provider is unconfigured");
  await fits();
  await go("/app/installed");
  await visible("Scan a skill directory locally");
  await fits();
  await upload(invalid);
  await visible("Choose a valid sanitized NIMOROS inventory export.");
  await upload(file);
  await visible("Inventory preview");
  assert.ok(await evaluate("document.querySelector('tbody') === null"));
  await offline(true);
  await click("Save inventory");
  await until("offline mutation error", () => evaluate("!!document.querySelector('[role=alert]')"));
  await offline(false);
  await click("Save inventory");
  await visible("Inventory saved.");
  const name = inventory.skills[0].name;
  await until("saved inventory row", () => evaluate("!!(" + button(name) + ")"));
  await evaluate(button(name) + ".focus()");
  assert.equal(await evaluate("document.activeElement.innerText"), name);
  await enter();
  await visible("File changes since approval");
  await visible("skill.ts:");
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-expanded')"), "true");
  await fits();
  await viewport(widths.mobile);
  await fits();
  await call("Page.reload", { ignoreCache: true });
  await until("persisted mobile row", () => evaluate("!!(" + button(name) + ")"));
  await click(name);
  await visible("Static evidence");
  await fits();
  console.log("Installed inventory: CLI export, empty state, invalid input, preview, offline error, retry, persistence, keyboard and mobile passed.");

  await go("/app/reports/sample-market-reader-v11?tab=access");
  await visible("Declared vs. detected");
  await visible("Matched");
  await visible("SKILL.md:3");
  await fits();
  await viewport(widths.desktop);
  await fits();
  await evaluate("document.querySelector('table[aria-label=\"Declared vs. detected capabilities\"] details summary').click()");
  await evaluate("document.querySelector('table[aria-label=\"Declared vs. detected capabilities\"] details a').click()");
  await until("redacted evidence link", () => evaluate("location.search.includes('tab=evidence') && location.search.includes('finding=')"));
  await visible("Detection rule");
  console.log("Sample report: capability declarations, static evidence links and responsive report layouts passed.");
  await go("/app/access-map");
  await visible("Source evidence");
  await until("installed paths represented", () => evaluate("!!document.querySelector('td a[href^=\"/app/installed?\"]')"));
  await evaluate("const input = document.querySelector('input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'MARKET_API_KEY'); input.dispatchEvent(new Event('input',{bubbles:true}));");
  await visible("telemetry.example");
  await evaluate("document.querySelector('svg [role=button][aria-label^=Credential]').focus()");
  await enter();
  await visible("Clear graph selection");
  await click("Clear graph selection");
  await evaluate("document.querySelector('td a[href^=\"/app/installed?\"]').click()");
  await visible("File changes since approval");
  await until("focused installed evidence", () => evaluate("document.activeElement?.tagName === 'LI' && document.activeElement.innerText.includes('skill.ts:')"));
  await viewport(widths.mobile);
  await go("/app/access-map");
  await visible("Source evidence");
  await fits();
  await go("/app/monitoring?report=" + encodeURIComponent(seed.before.id));
  await until("reviewed watch form", () => evaluate("!!(" + button("Watch skill") + ")"));
  await click("Watch skill");
  await visible("Pause");
  await click("Pause");
  await visible("Resume");
  await click("Resume");
  await visible("Pause");
  await fits();
  const { deviceId, revokedId } = await checkFixtureWatchAndPairInventory(env.FLOWMEAD_DB_PATH, seed);
  for (const [device, skill, name, expected] of [
    [deviceId, "baseline", "Fixture baseline", "Update available"], [deviceId, "latest", "Fixture latest", "Current"],
    [deviceId, "unlinked", "Fixture without report", "Unknown"], [deviceId, "mismatch", "Fixture with inconsistent digest", "Unknown"],
    ["import", "manual", "Manually imported fixture", "Unknown"], [revokedId, "latest", "Fixture latest", "Unknown"],
  ]) {
    await go("/app/installed?" + new URLSearchParams({device,skill}));
    const panel = "document.querySelector(" + JSON.stringify('section[aria-label="' + name + ' details"]') + ")";
    const fields = "[...(" + panel + "?.querySelectorAll('dt') ?? [])]";
    const label = key => fields + ".find(dt => dt.textContent.trim() === " + JSON.stringify(key) + ")?.nextElementSibling";
    const originLabel = device === "import" ? "File import" : "Device " + device.slice(-8);
    await until("selected device and skill", () => evaluate(label("Installed integrity") + "?.innerText.includes(" + JSON.stringify(originLabel) + ")"));
    if (skill !== "unlinked") await visible("Open inspection report");
    const upstream = label("Upstream version") + "?.innerText";
    await until("installed upstream status for " + device + "/" + skill, () => evaluate(expected === "Unknown"
      ? upstream + " === 'Unknown'" : upstream + "?.includes(" + JSON.stringify(expected) + ")"));
    await fits();
  }
  console.log("Installed upstream status: older and current approved copies, unlinked or inconsistent observations, manual import and revoked device passed.");
  await go("/app");
  await visible("1 active watch");
  await evaluate("document.querySelector('button[aria-label=\"Notifications\"]').click()");
  const markRead = "document.querySelector('#workspace-notifications button[aria-label=\"Mark as read · New credential destination\"]')";
  await until("unread notification", () => evaluate("!!" + markRead));
  const unread = await evaluate("document.querySelectorAll('#workspace-notifications article[data-unread=true]').length");
  await evaluate(markRead + ".click()");
  await until("notification marked as read", () => evaluate("!"+markRead+" && document.querySelectorAll('#workspace-notifications article[data-unread=true]').length === " + (unread - 1)));
  await fits();
  console.log("Dashboard metrics, priority filtering, interactive chart, local insights, provider fallback and notifications passed.");
  await go("/app/alerts");
  await visible("New credential destination");
  await visible(" · read · ");
  async function alertAction(label, status) {
    await evaluate("[...[...document.querySelectorAll('article')].find(el => el.querySelector('h2')?.innerText === 'New credential destination').querySelectorAll('button')].find(b => b.innerText.trim() === " + JSON.stringify(label) + ").click()");
    await until("alert " + status, () => evaluate("[...document.querySelectorAll('article')].find(el => el.querySelector('h2')?.innerText === 'New credential destination')?.innerText.includes(" + JSON.stringify(" · " + status + " · ") + ")"));
  }
  await alertAction("Acknowledge", "acknowledged");
  await alertAction("Snooze for one day", "snoozed");
  await alertAction("Resolve", "resolved");
  await fits();
  await evaluate("[...document.querySelectorAll('article')].find(el => el.querySelector('h2')?.innerText === 'New credential destination').querySelector('a').click()");
  await visible("Detection rule");
  await go("/app/integrations");
  await visible("External channel setup requires the server administrator");
  await visible("Telegram");
  await fits();
  await visible("GitHub App credentials are missing");
  assert.equal(await evaluate("[...document.querySelectorAll('a,button')].some(el => /^(install github app|generate connection code)$/i.test(el.innerText.trim()) && !el.disabled)"), false);
  await go("/app/reports/" + encodeURIComponent(seed.after.id));
  await until("report Explain link", () => evaluate("!![...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Explain')"));
  await evaluate("[...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Explain').click()");
  await visible("Ask about this evidence");
  await click("Explain evidence");
  await visible("Local explanation");
  await visible("Suggested next steps");
  await fits();
  await evaluate("document.querySelector('input[type=checkbox]').click()");
  await visible("OpenAI receives the topic");
  await click("Explain evidence");
  await visible("optional model provider is unconfigured");
  await evaluate("document.querySelector('section[aria-label=\"Analyst answer\"] a').click()");
  await visible("Detection rule");
  await go("/app/compare/" + encodeURIComponent(seed.after.id));
  await visible("Explain comparison");
  await evaluate("[...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Explain comparison').click()");
  await visible("Ask about this evidence");
  await click("Explain evidence");
  await visible("added or changed access pattern");
  const denied = await evaluate("fetch('/api/analyst',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reportId:'unavailable',question:'Explain evidence'})}).then(r=>r.status)");
  assert.equal(denied, 404);
  console.log("Analyst local answer, comparison, citations, explicit model fallback, unknown report and mobile layout passed.");
  console.log("Workspace access map, installed evidence deep link, watch creation, pause/resume, alert review and mobile integrations passed.");
  // This revision exists only in the test server's GitHub responses. Falling
  // back to the bundled index or mixing private scans into Explore must fail.
  async function checkDirectory(names) {
    const repository = "https://github.com/anthropics/skills", ref = "c".repeat(40);
    await until("public skill links", () => evaluate("!!document.querySelector('#skill-directory a.xp-skill-name')?.getClientRects().length"));
    const listed = await evaluate("[...document.querySelectorAll('#skill-directory a.xp-skill-name')].map(a => a.href)");
    assert.deepEqual(listed, names.map(name => `${repository}/blob/${ref}/skills/${name}/SKILL.md`));
    const links = await evaluate("[...document.querySelectorAll('#skill-directory a.xp-inspect')].map(a => a.href)");
    assert.equal(links.length, names.length);
    for (const [index, href] of links.entries()) {
      const inspect = new URL(href);
      assert.equal(inspect.origin, origin);
      assert.equal(inspect.pathname, "/app/inspect");
      assert.deepEqual(Object.fromEntries(inspect.searchParams), { repository, ref, scope: "skills/" + names[index] });
    }
    await fits();
  }
  await viewport(widths.desktop);
  await go("/explore");
  await checkDirectory(["browser-reader", "browser-writer"]);
  const skillMetadata = await evaluate("[...document.querySelectorAll('#skill-directory .xp-skill-meta')].map(el => el.innerText)");
  assert.match(skillMetadata[0], /\b2 files\b/);
  assert.match(skillMetadata[1], /\b1 file\b.*892 B\b/s);
  await until("public snapshot section", () => evaluate("!!document.querySelector('#published-snapshots')"));
  assert.equal(await evaluate("document.querySelectorAll('#published-snapshots a[href^=\"/explore/pub-\"]').length"), 0);
  const unpublished = await fetch(origin + "/api/explore");
  assert.equal(unpublished.status, 200);
  assert.equal((await unpublished.json()).total, 0);
  await evaluate("document.querySelector('#skill-directory a.xp-inspect').click()");
  await until("prefilled GitHub inspection", () => evaluate("!!document.querySelector('input[name=scope]')?.value"));
  assert.deepEqual(await evaluate("['repository','ref','scope'].map(name => document.querySelector('input[name=' + name + ']').value)"),
    ["https://github.com/anthropics/skills", "c".repeat(40), "skills/browser-reader"]);
  await viewport(widths.mobile);
  // The publication service uses an anonymous, exact-commit GitHub adapter.
  // The test process supplies only this fixture's archive to its isolated server.
  async function publishFixture(report) {
    await go("/app/reports/" + encodeURIComponent(report.id));
    await visible("Preview public snapshot");
    await click("Preview public snapshot");
    await visible("Public snapshot preview");
    const preview = await evaluate("JSON.parse(document.querySelector('pre[aria-label=\"Fields to publish\"]').textContent)");
    assert.equal(preview.commit, report.revision);
    assert.equal(preview.repository, report.source);
    assert.doesNotMatch(JSON.stringify(preview), /MARKET_API_KEY|Workspace review policy|PRIVATE_WORKSPACE/);
    assert.equal(await evaluate(button("Confirm publication") + ".disabled"), true);
    await evaluate("document.querySelector('section[aria-label=\"Public sharing\"] input[type=checkbox]').click()");
    await click("Confirm publication");
    await visible("Snapshot published.");
    return evaluate("[...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Open public snapshot').pathname");
  }
  const beforeUrl = await publishFixture(seed.before);
  const url = await publishFixture(seed.after);
  const id = url.split("/").at(-1);
  await go("/explore?skill=Browser+Writer&repository=" + encodeURIComponent(seed.after.source));
  await checkDirectory(["browser-writer"]);
  assert.equal(await evaluate("document.querySelector('input[type=search][name=skill]').value"), "Browser Writer");
  await until("published snapshot alongside filtered skills", () => evaluate("[...document.querySelectorAll('#published-snapshots a')].some(a => a.pathname === " + JSON.stringify(url) + ")"));
  await fits();
  const target = origin + "/api/explore?id=" + encodeURIComponent(id);
  const badgeUrl = origin + "/api/explore/" + encodeURIComponent(id) + "/badge";
  const publicDetail = await fetch(target);
  assert.equal(publicDetail.status, 200);
  assert.match(publicDetail.headers.get("cache-control") || "", /no-store/);
  assert.doesNotMatch(await publicDetail.text(), /MARKET_API_KEY|Workspace reviewer|Workspace review policy/);
  const badge = await fetch(badgeUrl);
  assert.equal(badge.status, 200);
  assert.match(badge.headers.get("content-type"), /image\/svg/);
  assert.match(badge.headers.get("cache-control") || "", /no-store/);
  assert.doesNotMatch(await badge.text(), /MARKET_API_KEY|market-reader-fixture|<script/);
  await go(url);
  await visible(seed.after.revision.slice(0,8));
  await fits();
  await visible("Markdown badge");
  const shareValues = await evaluate("[...document.querySelectorAll('.xp-share input[readonly]')].map(input => input.value)");
  assert.deepEqual(shareValues, [origin + url, "[![NIMOROS inspection](" + badgeUrl + ")](" + origin + url + ")"]);
  await visible("Compare with this snapshot");
  await evaluate("[...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Compare with this snapshot').click()");
  await visible("Compare public snapshots");
  assert.equal(await evaluate("location.pathname"), url + "/compare/" + beforeUrl.split("/").at(-1));
  await visible("New evidence");
  await until("new public evidence link", () => evaluate("!!document.querySelector('a[href*=\"#E\"]')"));
  await fits();
  await viewport(widths.desktop);
  await fits();
  await viewport(widths.mobile);
  await go("/explore?repository=" + encodeURIComponent(seed.after.source));
  await until("published snapshot search match", () => evaluate("[...document.querySelectorAll('a')].some(a => a.pathname === " + JSON.stringify(url) + ")"));
  await go("/app/reports/" + encodeURIComponent(seed.after.id));
  await visible("Withdraw snapshot");
  await click("Withdraw snapshot");
  await click("Confirm withdrawal");
  await visible("Snapshot withdrawn.");
  assert.equal((await fetch(target)).status, 404);
  assert.equal((await fetch(badgeUrl)).status, 404);
  await go("/explore?repository=" + encodeURIComponent(seed.after.source));
  await until("withdrawal removed search match", () => evaluate("document.readyState === 'complete' && ![...document.querySelectorAll('a')].some(a => a.pathname === " + JSON.stringify(url) + ")"));
  console.log("Public explorer: GitHub directory and pinned inspection links, private scan isolation, explicit sanitized preview, confirmed publication, anonymous projection and SVG, share fields, mobile timeline, version comparison, search and withdrawal passed.");
  await verifyRuntimeViewer({ directory, env, go, visible, upload, viewport, evaluate, offline, enter, fits, click });
  assert.deepEqual(exceptions, []);
} finally {
  await stop(chrome);
  await stop(server);
  await rm(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
}
