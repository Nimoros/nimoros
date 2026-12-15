import { createHash, randomBytes } from "node:crypto";
import { isRecord, WorkspaceError } from "./http";
import { siteOrigin } from "./site-origin.mjs";

type Config = { issuer: string; key: string; site: string };
const unavailable = () => new WorkspaceError("Sign-in is unavailable. You can keep using this browser as a guest.", 503);
const expired = () => new WorkspaceError("Start sign-in again in the same browser.", 400);

function origin(value: string | undefined) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.pathname !== "/" || url.username || url.password || url.search || url.hash) return;
    if (url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) {
      return url.origin;
    }
  } catch { return; }
}

export function authConfig(requestOrigin: string, env = process.env): Config | undefined {
  let site;
  try { site = siteOrigin(env); } catch { return; }
  const issuer = origin(env.NEXT_PUBLIC_SUPABASE_URL);
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISABLE_KEY;
  if (site && site === origin(requestOrigin) && issuer && key) return { issuer, key, site };
}

async function authRequest(config: Config, path: string, data?: object) {
  try {
    const response = await fetch(config.issuer + "/auth/v1/" + path, {
      method: data ? "POST" : "GET", cache: "no-store", redirect: "error",
      headers: { apikey: config.key, "Content-Type": "application/json" },
      body: data && JSON.stringify(data), signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429) throw new WorkspaceError("Please wait before requesting another sign-in.", 429);
      if (path.startsWith("token?")) throw expired();
      throw unavailable();
    }
    const result: unknown = await response.json();
    if (!isRecord(result)) throw unavailable();
    return result;
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw unavailable();
  }
}

export async function authProviders(config: Config) {
  const { external } = await authRequest(config, "settings");
  if (!isRecord(external)) throw unavailable();
  return { github: external.github === true, email: external.email === true };
}

// Bind the PKCE proof to both the initiating browser and its original guest workspace.
// The provider only receives a challenge, never the workspace cookie.
function verifier(nonce: string, guest: string) {
  return createHash("sha256").update(nonce + "." + guest).digest("base64url");
}

export async function startSignIn(config: Config, guest: string, provider: unknown, email?: unknown) {
  const nonce = randomBytes(32).toString("hex");
  const proof = {
    code_challenge: createHash("sha256").update(verifier(nonce, guest)).digest("base64url"),
    code_challenge_method: "s256",
  };
  const callback = config.site + "/api/auth/callback";
  if (provider === "github") {
    const query = new URLSearchParams({ provider, redirect_to: callback, ...proof });
    return { nonce, url: config.issuer + "/auth/v1/authorize?" + query };
  }
  if (provider !== "email" || typeof email !== "string" || email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw new WorkspaceError("Enter a valid email address.", 400);
  }
  await authRequest(config, "otp?redirect_to=" + encodeURIComponent(callback), {
    email: email.trim(), create_user: true, ...proof,
  });
  return { nonce };
}

export async function verifySignIn(config: Config, guest: string, nonce?: string, code?: string | null) {
  if (!nonce || !/^[0-9a-f]{64}$/.test(nonce) || !code || code.length > 512) throw expired();
  const data = await authRequest(config, "token?grant_type=pkce", {
    auth_code: code, code_verifier: verifier(nonce, guest),
  });
  // Only trust the direct TLS exchange with the configured issuer. Never accept a
  // client-supplied user ID, an unverified email, or an anonymous Supabase user.
  const user = data.user;
  if (typeof data.access_token !== "string" || !data.access_token || !isRecord(user) || user.is_anonymous ||
      typeof user.id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(user.id) ||
      typeof user.email_confirmed_at !== "string" || !Number.isFinite(Date.parse(user.email_confirmed_at))) {
    throw expired();
  }
  return createHash("sha256").update(config.issuer + "/" + user.id).digest("hex");
}
