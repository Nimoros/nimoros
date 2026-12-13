import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { test } from "node:test";
import { NotificationStore, enqueueNotifications } from "./notifications";
import { buildDelivery, isPublicAddress, parseChannel, pinnedDestination, type Outgoing } from "./notification-transport";
import { createWorkspaceDatabase } from "./workspace-database";
import { WorkspaceStore } from "./workspace-store";

test("notification endpoints require public DNS, reject mixed answers, and use fixed provider APIs", async () => {
  for (const address of ["127.1.1.1","10.0.0.1","172.30.0.1","192.168.0.2","169.254.169.254","168.63.129.16","224.0.0.1","198.19.2.3",
    "192.0.2.12","100.64.0.1","0.0.0.0","::1","::ffff:127.0.0.1","64:ff9b::c000:201","fc00::1","fe80::1","2001:db8::1","2002::1","3fff::1"]) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.ok(isPublicAddress("1.1.1.1") && isPublicAddress("2606:4700:4700::1111"));
  const url = new URL("https://hooks.example.org/notify");
  await assert.rejects(pinnedDestination(url, async () => [{address:"1.1.1.1",family:4},{address:"10.0.0.1",family:4}]), /restricted/);
  assert.equal(await pinnedDestination(url, async () => [{address:"1.1.1.1",family:4}]), "1.1.1.1");
  for (const dest of ["http://a.example.org", "https://example.org:8443", "https://alice@example.org", "https://127.1", "https://x.local", "https://[::1]"]) {
    assert.throws(() => parseChannel("webhook", { url: dest, secret: "x".repeat(32) }));
  }
  assert.throws(() => parseChannel("discord",{url:"https://discord.com.fake.com/api/webhooks/123456/dummydummydummydummydummy"}));
  const payload = buildDelivery(parseChannel("webhook", { url: url.href, secret: "k".repeat(32) }), "uuid", "new credential destination", "time");
  assert.equal(payload.headers["X-Nimoros-Signature"], "sha256="+createHmac("sha256","k".repeat(32)).update(payload.body).digest("hex"));
  assert.match(buildDelivery(parseChannel("telegram", { token: "123456:"+"x".repeat(24),chat:"-10101" }),"id","coverage","time").url.href, /^https:\/\/api.telegram.org\/bot/);
  const discord = buildDelivery(parseChannel("discord", {url:"https://discord.com/api/webhooks/123456/"+"x".repeat(40)}),"id","coverage","time");
  assert.deepEqual(JSON.parse(discord.body).allowed_mentions.parse, []);
  const email = buildDelivery(parseChannel("email", {key:"re_"+"x".repeat(20),from:"mail@example.org",to:"user@example.org"}),"id","coverage","time");
  assert.equal(email.headers["Idempotency-Key"],"id");
  assert.equal(email.url.origin,"https://api.resend.com");
  assert.equal(discord.url.searchParams.get("wait"), "true");
});

test("notification transactions, worker leases, retries and encrypted settings survive restart and isolate workspaces", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  const ws = new WorkspaceStore(db);
  const first = await ws.workspace();
  const second = await ws.workspace();
  let clock = Date.now()+3000;
  const key = randomBytes(32);
  const calls: Outgoing[] = [];
  let answer = 429;
  const fake = async (out: Outgoing) => { calls.push(out); return { status: answer, retryAfter: 100 }; };
  const fakeDNS = async () => "1.1.1.1";
  const make = () => new NotificationStore(db,key,fake,() => clock,fakeDNS);
  const store = make();
  const creds = {url:"https://alerts.example.org/opaque-path",secret:"private-fixture-secret-123456789012345"};
  await store.configure(first,"webhook",creds);
  const row = (await db.query("SELECT config FROM nimoros.notification_channels"))[0];
  assert.doesNotMatch(String(row.config),/example|fixture|opaque/);
  await db.transaction(first,true,async tx => {
    await enqueueNotifications(tx,first,"alert-contains-dummy-sensitive-value","credential-destination");
    await enqueueNotifications(tx,first,"alert-contains-dummy-sensitive-value","credential-destination");
  });
  const counted = await Promise.all([store.runOnce(),make().runOnce()]);
  assert.equal(counted[0]+counted[1],1);
  assert.equal(calls.length,1);
  assert.doesNotMatch(calls[0].body, /dummy-sensitive|fixture-secret|opaque-path/);
  const delivery=(await store.settings(first)).deliveries[0];
  assert.equal(delivery.status,"queued");
  assert.equal(delivery.attempts,1);
  assert.deepEqual((await store.settings(second)).channels,[]);
  assert.deepEqual((await store.settings(second)).deliveries,[]);
  clock+=99_000;
  assert.equal(await make().runOnce(),0);
  clock+=2000;
  answer=204;
  assert.equal(await make().runOnce(),1);
  assert.equal(calls[0].body,calls[1].body);
  assert.equal((await store.settings(first)).deliveries[0].status,"sent");
  await db.transaction(first,true,tx => enqueueNotifications(tx,first,"another","untrusted-private-content"));
  answer=302;
  await make().runOnce();
  let state=await store.settings(first);
  const failed=state.deliveries.find(d=>d.status==="failed")!;
  assert.equal(failed.detail,"Destination redirect blocked");
  assert.doesNotMatch(calls.at(-1)!.body,/untrusted-private-content/);
  await assert.rejects(store.retry(second,failed.id));
  await store.retry(first,failed.id);
  await store.disconnect(first,"webhook");
  state=await store.settings(first);
  assert.equal(state.deliveries.find(d=>d.id===failed.id)!.status,"cancelled");
  assert.equal((await db.query("SELECT config FROM nimoros.notification_channels"))[0].config,"");
  assert.equal(await store.runOnce(),0);
});

test("all four opt-in adapters send allowlisted categories through a fake transport, with bounded retries and lease recovery", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  const workspace = await new WorkspaceStore(db).workspace();
  let now = Date.now() + 1000;
  const received: Outgoing[] = [];
  const sender = new NotificationStore(db, randomBytes(32), async out => {
    received.push(out);
    return {status: 503};
  }, () => now, async () => "1.1.1.1");
  await sender.configure(workspace,"telegram",{token:"123456:"+"x".repeat(24),chat:"-10101"});
  await sender.configure(workspace,"discord",{url:"https://discord.com/api/webhooks/123456/"+"x".repeat(40)});
  await sender.configure(workspace,"email",{key:"re_"+"x".repeat(20),from:"mail@example.org",to:"user@example.org"});
  await sender.configure(workspace,"webhook",{url:"https://hooks.example.org/notify",secret:"x".repeat(36)});
  await db.transaction(workspace,true,tx => enqueueNotifications(tx,workspace,"redacted-reference","coverage-regression"));
  // Simulate one interrupted claim. The lease is already expired and is reclaimable.
  await db.query("UPDATE nimoros.notification_deliveries SET status='sending',lease='expired',attempts=1 WHERE channel='email' AND workspace=?", [workspace]);
  for (let round=0;round<6;round++) { await sender.runOnce(); now+=86_400_000; }
  const history=await sender.settings(workspace);
  assert.equal(history.deliveries.length,4);
  assert.ok(history.deliveries.every(row => row.status==="failed" && row.attempts===5 && row.canRetry));
  assert.equal(received.length,19);
  assert.equal(new Set(received.map(out=>out.url.hostname)).size,4);
  assert.ok(received.every(out => !out.body.includes("redacted-reference")));
  await sender.configure(workspace,"email",{key:"re_"+"y".repeat(20),from:"new@example.org",to:"user@example.org"});
  assert.equal((await sender.settings(workspace)).deliveries.find(row=>row.channel==="email")!.canRetry,false);
});

test("weekly email summaries need separate consent, deduplicate scheduled sends and never include source details", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  const ws = new WorkspaceStore(db);
  const first = await ws.workspace(), other = await ws.workspace();
  const week = 7 * 24 * 60 * 60 * 1000;
  const start = Date.now();
  let now = start, status = 200;
  const key = randomBytes(32);
  const deliveries: Outgoing[] = [];
  const make = () => new NotificationStore(db, key, async payload => { deliveries.push(payload); return { status }; }, () => now);
  const store = make();
  const config = { key: "re_" + "x".repeat(20), from: "mail@example.org", to: "user@example.org" };
  await assert.rejects(store.setWeeklyDigest(first, true), { status: 409 });
  for (const id of [first, other]) await store.configure(id, "email", config);
  assert.equal((await store.settings(first)).nextDigestAt, null);
  await store.setWeeklyDigest(first, true);
  now += 1000;
  await store.setWeeklyDigest(first, true);
  assert.equal((await store.settings(first)).nextDigestAt, new Date(start + week).toISOString());
  for (const [ws, id, timestamp] of [[first, "recent", start + 1], [first, "old", start - 1], [other, "foreign", start + 1]] as const) {
    await db.query("INSERT INTO nimoros.monitor_alerts(workspace,id,created_at,data) VALUES(?,?,?,?)",
      [ws, id, new Date(timestamp).toISOString(), "PRIVATE_ALERT_CONTENT"]);
  }
  assert.equal(await store.runOnce(), 0);
  now = start + week;
  await Promise.all([store.runOnce(), make().runOnce()]);
  assert.equal(deliveries.length, 1);
  const sent = JSON.parse(deliveries[0].body);
  assert.equal(sent.subject, "NIMOROS weekly security summary");
  assert.match(sent.text, /New monitoring alerts\s+1/);
  assert.doesNotMatch(sent.text, /PRIVATE|recent|foreign/);
  assert.equal((await store.settings(first)).deliveries[0].weekly, true);
  assert.equal((await store.settings(other)).deliveries.length, 0);
  now += 3 * week;
  status = 503;
  assert.equal(await store.runOnce(), 1);
  assert.equal(deliveries.length, 2, "missed weeks should not flood the recipient");
  await store.setWeeklyDigest(first, false);
  now += week;
  assert.equal(await store.runOnce(), 0, "opt-out cancels queued retries too");
  await store.setWeeklyDigest(first, true);
  await store.configure(first, "email", { ...config, to: "another@example.org" });
  assert.equal((await store.settings(first)).nextDigestAt, null);
  await store.setWeeklyDigest(first, true);
  await store.disconnect(first, "email");
  assert.equal((await store.settings(first)).nextDigestAt, null);
});
