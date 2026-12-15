import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { AccountStore, sessionSeconds } from "./auth";
import { authConfig, authProviders, startSignIn, verifySignIn } from "./supabase-auth";
import { siteOrigin } from "./site-origin.mjs";
import { createWorkspaceDatabase } from "./workspace-database";
import { WorkspaceStore } from "./workspace-store";

test("signing in claims a guest once, preserves other guest data and supports single and all-device revocation", async t => {
  const db = createWorkspaceDatabase(":memory:");
  t.after(() => db.close());
  const store = new WorkspaceStore(db);
  let now = Date.now();
  const accounts = new AccountStore(db, () => now);
  const first = await store.workspace(), other = await store.workspace();
  assert.equal(await accounts.guest(first), first);
  const linked = await accounts.signIn(first, "one");
  assert.equal(linked.claimedGuest, true);
  assert.equal(await accounts.guest(first), undefined);
  assert.equal(await accounts.session(first), undefined);
  assert.equal((await accounts.session(linked.token))?.workspace, first);
  await assert.rejects(accounts.signIn(first, "two"), { status: 409 });
  const returned = await accounts.signIn(other, "one");
  assert.equal(returned.claimedGuest, false);
  assert.equal(await accounts.guest(other), other);
  assert.equal((await accounts.session(returned.token))?.workspace, first);
  const another = await accounts.signIn(other, "two");
  assert.equal((await accounts.session(another.token))?.workspace, other);
  const rows = await db.query("SELECT token_hash FROM nimoros.workspace_sessions");
  assert.ok(!rows.some(row => row.token_hash === returned.token));
  await accounts.signOut(linked.token, false);
  assert.equal(await accounts.session(linked.token), undefined);
  assert.ok(await accounts.session(returned.token));
  const third = await accounts.signIn(await store.workspace(), "one");
  await accounts.signOut(returned.token, true);
  assert.equal(await accounts.session(third.token), undefined);
  assert.equal(await accounts.session(returned.token), undefined);
  assert.ok(await accounts.session(another.token));
  now += sessionSeconds * 1000;
  assert.equal(await accounts.session(another.token), undefined);
});

test("a domainless production build keeps sign-in disabled and rejects invalid explicit origins", () => {
  const env = { NODE_ENV: "production" as const, NIMOROS_SITE_URL: "  ", FLOWMEAD_SITE_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: "https://auth.example", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-test-key" };
  assert.equal(siteOrigin(env), undefined);
  assert.equal(authConfig("https://untrusted.example", env), undefined);
  assert.equal(authConfig(env.FLOWMEAD_SITE_URL, env), undefined);
  assert.ok(authConfig(env.FLOWMEAD_SITE_URL, { ...env, NODE_ENV: "development" }));
  for (const value of ["invalid", "http://example.org", "https://localhost", "https://user@example.org", "https://example.org/path",
    "example.org/path", "user@example.org", "//example.org", "example.org?query", "127.0.0.1", "example.org#id"]) {
    const invalid = { ...env, NIMOROS_SITE_URL: value };
    assert.throws(() => siteOrigin(invalid), /NIMOROS_SITE_URL/);
    assert.equal(authConfig(value, invalid), undefined);
  }
});

test("the configured domain normalizes to a single HTTPS origin for sign-in", () => {
  const env = { NODE_ENV: "production" as const, NIMOROS_SITE_URL: " Inspect.Example.org/ ",
    NEXT_PUBLIC_SUPABASE_URL: "https://auth.example", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-test-key" };
  const site = "https://inspect.example.org";
  assert.equal(siteOrigin(env), site);
  assert.equal(authConfig("https://INSPECT.example.org:443", env)?.site, site);
  for (const other of ["http://inspect.example.org", site + ":8443", site + ".other.org", "https://user@inspect.example.org"]) {
    assert.equal(authConfig(other, env), undefined);
  }
});

test("Supabase GitHub and email sign-in use a fixed callback and a workspace-bound PKCE proof", async t => {
  const site = "https://inspect.example";
  const issuer = "https://auth.example";
  const env = { NODE_ENV: "test" as const, NIMOROS_SITE_URL: site, NEXT_PUBLIC_SUPABASE_URL: issuer,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-test-key" };
  assert.equal(authConfig("https://other.example", env), undefined);
  assert.equal(authConfig(site, { ...env, NEXT_PUBLIC_SUPABASE_URL: "http://auth.example" }), undefined);
  assert.equal(authConfig(site, { ...env, NIMOROS_SITE_URL: "" }), undefined);
  const config = authConfig(site, env)!;
  const guest = "1".repeat(64);
  let challenge = "", confirmed = true;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.origin, issuer);
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.equal(new Headers(init.headers).get("apikey"), "public-test-key");
    if (url.pathname.endsWith("/settings")) return Response.json({ external: { github: true, email: true } });
    const body = JSON.parse(String(init.body));
    assert.ok(!String(init.body).includes(guest));
    if (url.pathname.endsWith("/otp")) {
      assert.equal(url.searchParams.get("redirect_to"), site + "/api/auth/callback");
      assert.equal(body.code_challenge_method, "s256");
      assert.equal(body.email, "me@example.com");
      challenge = body.code_challenge;
      return Response.json({});
    }
    assert.equal(url.searchParams.get("grant_type"), "pkce");
    if (createHash("sha256").update(body.code_verifier).digest("base64url") !== challenge) {
      return new Response("invalid exchange", { status: 400 });
    }
    return Response.json({ access_token: "private", user: {
      id: "00000000-0000-0000-0000-000000000001", email_confirmed_at: confirmed ? new Date().toISOString() : null,
    } });
  });
  assert.deepEqual(await authProviders(config), { github: true, email: true });
  const github = await startSignIn(config, guest, "github");
  const url = new URL(github.url!);
  assert.equal(url.origin, issuer);
  assert.equal(url.searchParams.get("redirect_to"), site + "/api/auth/callback");
  assert.equal(url.searchParams.get("code_challenge_method"), "s256");
  assert.ok(!url.href.includes(github.nonce) && !url.href.includes(guest));
  challenge = url.searchParams.get("code_challenge")!;
  const identity = await verifySignIn(config, guest, github.nonce, "test");
  assert.match(identity, /^[a-f0-9]{64}$/);
  await assert.rejects(verifySignIn(config, guest, undefined, "test"), { status: 400 });
  await assert.rejects(verifySignIn(config, "2".repeat(64), github.nonce, "test"), { status: 400 });
  await assert.rejects(startSignIn(config, guest, "email", "invalid"), { status: 400 });
  const email = await startSignIn(config, guest, "email", "me@example.com");
  assert.equal(await verifySignIn(config, guest, email.nonce, "test"), identity);
  confirmed = false;
  await assert.rejects(verifySignIn(config, guest, email.nonce, "test"), { status: 400 });
});
