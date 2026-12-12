import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { lstatSync, realpathSync } from "node:fs";
import { readBoundedFile } from "../installed/manifest";
import { within } from "../installed/local-state";
import { parsePolicy } from "../validation";
import type { Policy } from "../model";
import { publicHttpsDestination } from "../server/notification-transport";

export interface Capability {
  operation: "external_api";
  url: string;
  method: "GET" | "HEAD";
  credential?: string;
  reason: string;
}
export interface RuntimeConfig { schemaVersion: 1; policy: Policy; capabilities: Capability[] }

type ConfigFile = { filename:string; canonical:string; stamp:string };
const origins = new WeakMap<RuntimeConfig,ConfigFile>();
function stamp(file:string) {
  const st=lstatSync(file,{bigint:true});
  return [st.dev,st.ino,st.size,st.ctimeNs,st.mtimeNs,st.mode].join("/");
}
export function configFileGuard(config:RuntimeConfig) {
  const file=origins.get(config);
  return {
    stamp:file?.stamp ?? null,
    current:()=> {
      if (!file) return true;
      try { return realpathSync(file.filename)===file.canonical && stamp(file.canonical)===file.stamp; }
      catch { return false; }
    },
  };
}
const looksSensitive = /(?:gh[pousr]_|github_pat_|sk-(?:proj-)?[a-z0-9]{8,}|AKIA[A-Z0-9]{12,}|xox[baprs]-|[a-zA-Z0-9]{40,})/i;

function object(input: unknown, keys: string[]): input is Record<string, unknown> {
  return !!input && typeof input === "object" && !Array.isArray(input) && Object.keys(input).every(k => keys.includes(k));
}

export function parseRuntimeConfig(input: unknown): RuntimeConfig {
  if (!object(input, ["schemaVersion","policy","capabilities"]) || input.schemaVersion !== 1 ||
    !Array.isArray(input.capabilities) || input.capabilities.length > 32 || !input.policy) throw new Error("Invalid runtime configuration.");
  const policy = parsePolicy(JSON.stringify(input.policy));
  const capabilities: Capability[] = input.capabilities.map(raw => {
    if (!object(raw, ["operation","url","method","reason","credential"]) || raw.operation !== "external_api" ||
      (raw.method !== "GET" && raw.method !== "HEAD") || typeof raw.reason !== "string" ||
      !/^[a-zA-Z0-9][a-zA-Z0-9 _.,()-]{0,159}$/.test(raw.reason) || looksSensitive.test(raw.reason)) throw new Error("Invalid runtime capability.");
    const url = publicHttpsDestination(raw.url);
    if (url.pathname.length > 240 || looksSensitive.test(url.hostname + url.pathname) || url.search || url.hash || typeof raw.url !== "string" || raw.url.includes("#") || raw.url.includes("?") ||
      !/^\/[A-Za-z0-9_./~-]*$/.test(url.pathname) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(raw.url) || raw.url.includes("%")) {
      throw new Error("Use an exact public HTTPS origin and plain resource path.");
    }
    if (raw.credential !== undefined && (typeof raw.credential !== "string" || !/^[A-Z_][A-Z0-9_]{0,126}$/.test(raw.credential))) {
      throw new Error("Invalid runtime credential reference.");
    }
    return { operation:"external_api", method:raw.method, url:url.href, reason:raw.reason, ...(typeof raw.credential === "string" && {credential:raw.credential}) };
  });
  return { schemaVersion:1, policy, capabilities };
}

export function readRuntimeConfig(filename: string, skillRoot: string) {
  const input = resolve(filename);
  const root = realpathSync(skillRoot);
  const canonical = realpathSync(input);
  if (within(root,canonical) || within(root,input) || lstatSync(input).isSymbolicLink()) throw new Error("Select a trusted runtime configuration outside the skill.");
  const user = process.getuid?.();
  const stat = lstatSync(canonical);
  if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o022) || (user !== undefined && stat.uid !== user && stat.uid !== 0)) {
    throw new Error("Runtime configuration must be a regular, owner-controlled file.");
  }
  let dir = dirname(canonical);
  while (true) {
    const parent = lstatSync(dir);
    const trustedOwner = user === undefined || parent.uid === 0 || parent.uid === user;
    // Root-owned sticky temporary directories may contain an owner-only child.
    if (!trustedOwner || ((parent.mode & 0o022) && !(parent.uid === 0 && (parent.mode & 0o1000)))) throw new Error("Unsafe runtime configuration directory.");
    if (dir === dirname(dir)) break;
    dir = dirname(dir);
  }
  if (realpathSync(input) !== canonical) throw new Error("Runtime configuration changed.");
  try {
    const before=stamp(canonical);
    const config=parseRuntimeConfig(JSON.parse(readBoundedFile(canonical,64*1024).toString("utf8")));
    if (stamp(canonical)!==before || realpathSync(input)!==canonical) throw new Error("Configuration changed while reading.");
    origins.set(config,{filename:input,canonical,stamp:before});
    return config;
  }
  catch { throw new Error("Runtime configuration is invalid or unreadable."); }
}

export function runtimeConfigHash(config: RuntimeConfig) {
  return createHash("sha256").update(JSON.stringify(parseRuntimeConfig(config))).digest("hex");
}
