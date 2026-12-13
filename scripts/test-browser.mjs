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
  // These skills only exist on the disposable server. The other publishers
  // are offline and may independently provide saved results for "browser".
  const reader = "anthropics/skills/skills/browser-reader";
  const writer = "anthropics/skills/skills/browser-writer";
  const canvas = "openai/skills/skills/.curated/browser-canvas";
  const readerCard = `document.querySelector('li[data-skill="${reader}"]')`;
  async function checkDirectory(keys) {
    await until("public skill links", () => evaluate("!!document.querySelector('#skill-directory a.xp-skill-name')?.getClientRects().length"));
    const cards = await evaluate(`Object.fromEntries([...document.querySelectorAll('#skill-directory li[data-skill]')]
      .filter(li => ${JSON.stringify([reader, writer, canvas])}.includes(li.dataset.skill)).map(li => [li.dataset.skill, {
        source: li.querySelector('a.xp-skill-name').href,
        inspect: li.querySelector('a.xp-inspect').href,
        metadata: li.querySelector('.xp-skill-meta').innerText,
        text: li.innerText,
      }]))`);
    assert.deepEqual(Object.keys(cards).sort(), [...keys].sort());
    for (const key of keys) {
      const [owner, repo, ...path] = key.split("/");
      const repository = `https://github.com/${owner}/${repo}`, ref = (key === canvas ? "e" : "c").repeat(40);
      const scope = path.join("/");
      assert.equal(cards[key].source, `${repository}/blob/${ref}/${scope}/SKILL.md`);
      const inspect = new URL(cards[key].inspect);
      assert.equal(inspect.origin, origin);
      assert.equal(inspect.pathname, "/app/inspect");
      assert.deepEqual(Object.fromEntries(inspect.searchParams), { repository, ref, scope });
    }
    await fits();
    return cards;
  }
  await viewport(widths.desktop);
  await go("/explore?skill=browser");
  const cards = await checkDirectory([reader, writer, canvas]);
  assert.match(cards[reader].metadata, /\b2 files\b/);
  assert.match(cards[writer].metadata, /\b1 file\b.*892 B\b/s);
  for (const [key, description, author, installs, forks] of [
    [reader, "Read a page transcript", "Reader Team", 863, 71],
    [writer, "Compose a page transcript", "Writer Team", 97, 71],
    [canvas, "Draw a canvas", "Canvas Team", 671, 24],
  ]) {
    const { text } = cards[key];
    assert.ok(text.includes(description) && text.includes(author), text);
    assert.match(text, new RegExp(`\\b${installs}\\b`));
    assert.match(text, new RegExp(`\\b${forks}\\b`));
  }
  await until("public snapshot section", () => evaluate("!!document.querySelector('#published-snapshots')"));
  assert.equal(await evaluate("document.querySelectorAll('#published-snapshots a[href^=\"/explore/pub-\"]').length"), 0);
  const unpublished = await fetch(origin + "/api/explore");
  assert.equal(unpublished.status, 200);
  assert.equal((await unpublished.json()).total, 0);
  const ratingsUrl = origin + "/api/explore/ratings";
  const readerCookie = "flowmead_workspace=" + seed.workspace;
  async function readRating(cookie) {
    const response = await fetch(ratingsUrl, { headers: cookie ? { Cookie: cookie } : {} });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") || "", /no-store/);
    const { ratings } = await response.json();
    assert.ok(!JSON.stringify(ratings).includes(seed.workspace));
    return ratings[reader];
  }
  async function writeRating(cookie, body, requestOrigin = origin) {
    const response = await fetch(ratingsUrl, {
      method: "PUT", headers: { Cookie: cookie, Origin: requestOrigin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    await response.arrayBuffer();
    return response.status;
  }
  async function rateReader(stars) {
    await until("rating button enabled", () => evaluate(`document.readyState === 'complete' && !!${readerCard}?.querySelector('.xp-rate:enabled')`));
    await evaluate(`${readerCard}.querySelector('.xp-rate').click()`);
    await until("rating dialog", () => evaluate("!!document.querySelector('dialog[open]')"));
    await fits();
    if (stars !== null) {
      await evaluate(`document.querySelector('dialog[open] [aria-label="${stars} stars"]').click()`);
    }
    const label = stars === null ? "Remove rating" : "Save rating";
    const action = `[...document.querySelectorAll('dialog[open] button:enabled')].find(b => b.innerText.trim() === ${JSON.stringify(label)})`;
    await until(label, () => evaluate("!!(" + action + ")"));
    await evaluate(action + ".click()");
    await until("rating dialog closed", () => evaluate("!document.querySelector('dialog[open]')"));
  }
  for (const body of [{ skill: reader, rating: 1.5 }, { skill: reader, rating: 6 }, { rating: 4 },
    { skill: reader + "-unlisted", rating: 3 }]) {
    assert.ok([400, 404].includes(await writeRating(readerCookie, body)));
  }
  assert.equal(await writeRating(readerCookie, { skill: reader, rating: 2 }, "https://untrusted.invalid"), 403);
  await rateReader(4);
  assert.deepEqual(await readRating(readerCookie), { average: 4, count: 1, mine: 4 });
  assert.deepEqual(await readRating(), { average: 4, count: 1, mine: null });
  await go("/explore?skill=browser-reader");
  await checkDirectory([reader]);
  await viewport(widths.mobile);
  await rateReader(5);
  assert.deepEqual(await readRating(readerCookie), { average: 5, count: 1, mine: 5 });
  const other = await fetch(ratingsUrl, {
    method: "PUT", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ skill: reader, rating: 2 }),
  });
  assert.equal(other.status, 200);
  const otherCookie = other.headers.get("set-cookie")?.split(";")[0];
  await other.arrayBuffer();
  assert.match(otherCookie || "", /^flowmead_workspace=[a-f0-9]{64}$/);
  assert.deepEqual(await readRating(readerCookie), { average: 3.5, count: 2, mine: 5 });
  assert.deepEqual(await readRating(otherCookie), { average: 3.5, count: 2, mine: 2 });
  await go("/explore?skill=browser-reader");
  await checkDirectory([reader]);
  await rateReader(null);
  assert.deepEqual(await readRating(readerCookie), { average: 2, count: 1, mine: null });
  assert.equal(await writeRating(otherCookie, { skill: reader, rating: null }), 200);
  assert.deepEqual(await readRating(readerCookie), { average: null, count: 0, mine: null });
  console.log("Explorer: global sources, authors, descriptions, GitHub forks, skill installs, ratings, updates, removal and workspace isolation passed.");
  await evaluate(`${readerCard}.querySelector('a.xp-inspect').click()`);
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
    assert.equal(preview.engine, "nimoros-static/4");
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
  await checkDirectory([writer]);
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
