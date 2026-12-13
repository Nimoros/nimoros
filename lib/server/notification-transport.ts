import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { request } from "node:https";
import { createHmac } from "node:crypto";
import { isRecord, WorkspaceError } from "./http";
import type { ChannelKind } from "../notifications";

export type ChannelConfig =
  | { kind: "telegram"; token: string; chat: string }
  | { kind: "discord"; url: string }
  | { kind: "email"; key: string; from: string; to: string }
  | { kind: "webhook"; url: string; secret: string };

export interface Outgoing {
  url: URL;
  body: string;
  headers: Record<string, string>;
}
export interface DeliveryResponse { status: number; retryAfter?: number }
export type Transport = (payload: Outgoing) => Promise<DeliveryResponse>;
type Lookup = (host: string) => Promise<{ address: string; family: number }[]>;

const reserved = new BlockList();
for (const [cidr, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.31.196.0", 24], ["192.52.193.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["192.175.48.0", 24], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4], ["168.63.129.16", 32],
] as const) reserved.addSubnet(cidr, bits, "ipv4");
for (const [cidr, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["2620:4f:8000::", 48], ["3fff::", 20]] as const) {
  reserved.addSubnet(cidr, bits, "ipv6");
}
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string) {
  if (address.includes("%")) return false;
  const family = isIP(address);
  if (family === 4) return !reserved.check(address, "ipv4");
  return family === 6 && globalV6.check(address, "ipv6") && !reserved.check(address, "ipv6");
}

export function publicHttpsDestination(value: unknown) {
  const invalid = () => new WorkspaceError("Use a public HTTPS destination on port 443.", 400);
  if (typeof value !== "string" || value.length > 2048 || /[\s\\]/.test(value)) throw invalid();
  let url: URL;
  try { url = new URL(value); } catch { throw invalid(); }
  // Do not permit IP literals or single-label hosts. Resolve names again for every delivery.
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.port || isIP(url.hostname)
    || !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(url.hostname)
    || /\.(?:local|localhost|internal|test|invalid|onion|home|arpa)$/i.test(url.hostname)) throw invalid();
  return url;
}

export async function pinnedDestination(url: URL, resolve: Lookup = host => lookup(host, { all: true, verbatim: true })) {
  publicHttpsDestination(url.href);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const addresses = await Promise.race([resolve(url.hostname), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Destination lookup timed out.")), 5000);
    })]);
    if (!addresses.length || addresses.some(row => row.family !== isIP(row.address) || !isPublicAddress(row.address))) {
      throw new WorkspaceError("Destination resolved to a restricted address.", 400);
    }
    return addresses[0].address;
  } finally { clearTimeout(timer); }
}

function field(value: unknown, pattern: RegExp, label: string) {
  if (typeof value !== "string" || value.length > 512 || !pattern.test(value)) throw new WorkspaceError("Enter a valid " + label + ".", 400);
  return value;
}

const email = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-zA-Z0-9.-]{1,180}\.[a-zA-Z]{2,24}$/;
export function parseChannel(kind: ChannelKind, input: unknown): ChannelConfig {
  if (!isRecord(input)) throw new WorkspaceError("Enter the channel configuration.", 400);
  if (kind === "telegram") return { kind, token: field(input.token, /^\d{5,20}:[A-Za-z0-9_-]{20,100}$/, "bot token"), chat: field(input.chat, /^-?\d{1,20}$|^@[A-Za-z0-9_]{5,32}$/, "chat ID") };
  if (kind === "email") return { kind, key: field(input.key, /^re_[A-Za-z0-9_-]{12,150}$/, "Resend API key"), from: field(input.from, email, "sender email"), to: field(input.to, email, "recipient email") };
  const url = publicHttpsDestination(input.url);
  if (kind === "discord") {
    if (url.hostname !== "discord.com" || url.search || !/^\/api\/webhooks\/\d{5,24}\/[a-zA-Z0-9_-]{20,150}$/.test(url.pathname)) {
      throw new WorkspaceError("Enter a Discord webhook URL.", 400);
    }
    return { kind, url: url.href };
  }
  return { kind, url: url.href, secret: field(input.secret, /^[!-~]{32,256}$/, "32 to 256 character webhook signing secret") };
}

export function buildDelivery(config: ChannelConfig, id: string, category: string, timestamp: string, weekly = false): Outgoing {
  const text = "NIMOROS monitoring alert: " + category + ". Open Alerts in your workspace to review the evidence.";
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (config.kind === "telegram") return { url: new URL("https://api.telegram.org/bot" + config.token + "/sendMessage"), headers,
    body: JSON.stringify({ chat_id: config.chat, text, link_preview_options: { is_disabled: true } }) };
  if (config.kind === "discord") {
    const url = new URL(config.url);
    url.searchParams.set("wait", "true");
    return { url, headers, body: JSON.stringify({ content: text, allowed_mentions: { parse: [] } }) };
  }
  if (config.kind === "email") return { url: new URL("https://api.resend.com/emails"), headers: { ...headers, Authorization: "Bearer " + config.key, "Idempotency-Key": id },
    body: JSON.stringify({ from: config.from, to: [config.to], subject: weekly ? "NIMOROS weekly security summary" : "NIMOROS monitoring alert",
      text: weekly ? category : text }) };
  const body = JSON.stringify({ schemaVersion: 1, id, event: "monitoring.alert", category, createdAt: timestamp });
  const signature = createHmac("sha256", config.secret).update(body).digest("hex");
  return { url: new URL(config.url), body, headers: { ...headers, "X-Nimoros-Delivery": id, "X-Nimoros-Signature": "sha256=" + signature } };
}

// Connect directly to the vetted address. TLS and HTTP retain the original hostname;
// a second DNS lookup, proxy environment variable or redirect cannot change the peer.
export const deliverHttps: Transport = async ({ url, body, headers }) => {
  const address = await pinnedDestination(url);
  return new Promise((resolve, reject) => {
    const req = request({ hostname: address, port: 443, family: isIP(address), servername: url.hostname, method: "POST",
      path: url.pathname + url.search, headers: { ...headers, Host: url.hostname, "Content-Length": Buffer.byteLength(body) },
      agent: false, rejectUnauthorized: true, minVersion: "TLSv1.2", maxHeaderSize: 16 * 1024, signal: AbortSignal.timeout(8000),
    }, response => {
      const retry = response.headers["retry-after"];
      const seconds = typeof retry === "string" && /^\d{1,7}$/.test(retry) ? Number(retry) : undefined;
      resolve({ status: response.statusCode ?? 0, retryAfter: seconds });
      response.destroy();
    });
    req.on("error", () => reject(new Error("Unable to deliver notification.")));
    req.end(body);
  });
};
