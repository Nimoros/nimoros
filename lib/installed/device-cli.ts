import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, realpath, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { inventoryLimit, parseInventory } from "./inventory";

interface Device { origin: string; deviceId: string; token: string }

function safeOrigin(value: string) {
  const url = new URL(value);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(loopback && url.protocol === "http:"))
    || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Use an HTTPS workspace origin or a loopback HTTP origin.");
  }
  return url.origin;
}

async function stateFile() {
  const directory = resolve(process.env.NIMOROS_STATE_DIR || join(homedir(), ".nimoros"));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const info = await lstat(directory);
  if (info.isSymbolicLink() || !info.isDirectory() || (process.getuid && info.uid !== process.getuid())
    || (process.platform !== "win32" && (info.mode & 0o077) !== 0)) {
    throw new Error("Choose an owner-only NIMOROS_STATE_DIR.");
  }
  return join(await realpath(directory), "device.json");
}

async function readLocalFile(path: string, max: number, privateFile = false) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > max || (privateFile && process.platform !== "win32" &&
      ((info.mode & 0o077) !== 0 || (process.getuid && info.uid !== process.getuid())))) throw new Error("Invalid or oversized input file.");
    const buffer = Buffer.alloc(max + 1);
    let used = 0;
    while (used < buffer.length) {
      const { bytesRead } = await handle.read(buffer, used, buffer.length - used);
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (used > max) throw new Error("Input exceeds its size limit.");
    return JSON.parse(buffer.subarray(0, used).toString("utf8"));
  } finally { await handle.close(); }
}

function validateDevice(data: unknown): Device {
  if (!data || typeof data !== "object" || !("origin" in data) || typeof data.origin !== "string"
    || !("deviceId" in data) || typeof data.deviceId !== "string" || !/^device-[0-9a-f]{24}$/.test(data.deviceId)
    || !("token" in data) || typeof data.token !== "string" || !/^nd_[A-Za-z0-9_-]{64}$/.test(data.token)) {
    throw new Error("Invalid device credential. Pair this device from Installed Skills.");
  }
  return { deviceId: data.deviceId, origin: safeOrigin(data.origin), token: data.token };
}

async function device() {
  try { return validateDevice(await readLocalFile(await stateFile(), 4096, true)); }
  catch { throw new Error("Open Installed Skills and pair this device first."); }
}

async function send(origin: string, endpoint: string, body: unknown, token?: string) {
  const response = await fetch(origin + endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("Workspace rejected the request (HTTP " + response.status + "). Check the pairing, input, and connection.");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Invalid response from the workspace.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16 * 1024) { await reader.cancel(); throw new Error("Invalid response from the workspace."); }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { reader.releaseLock(); }
}

export async function fetchReviewedApproval(reportId: string, digest: string): Promise<unknown> {
  const paired = await device();
  return send(paired.origin, "/api/installed/approval", { reportId, digest }, paired.token);
}

export async function runDeviceCli(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  const { values } = parseArgs({ args: rest, options: {
    url: { type: "string" }, code: { type: "string" }, file: { type: "string" }, confirm: { type: "boolean" },
  } });
  const endpoint = "/api/installed/device";
  if (command === "pair") {
    if (!values.url || !values.code || !/^[a-f0-9]{32}$/.test(values.code)) throw new Error("Use pair --url <workspace-origin> --code <pairing-code>.");
    const origin = safeOrigin(values.url);
    const filename = await stateFile();
    const handle = await open(filename, "wx", 0o600).catch(() => { throw new Error("A local pairing exists or the state directory is unavailable. Disconnect before pairing again."); });
    try {
      const result = await send(origin, endpoint, { action: "pair", code: values.code });
      const credential = validateDevice({ origin, deviceId: result.deviceId, token: result.token });
      await handle.writeFile(JSON.stringify(credential));
      await handle.sync();
      await chmod(filename, 0o600);
    } catch (error) {
      await unlink(filename);
      throw error;
    } finally { await handle.close(); }
    process.stdout.write("Device paired. Use sync to preview and send an inventory.\n");
    return 0;
  }
  if (command === "sync") {
    if (!values.file) throw new Error("Use sync --file <inventory.json> to preview the exact fields to send.");
    const inventory = parseInventory(await readLocalFile(values.file, inventoryLimit));
    if (!values.confirm) {
      process.stdout.write(JSON.stringify(inventory, null, 2) + "\n");
      process.stderr.write("Preview only. Add --confirm to send this inventory to the paired workspace.\n");
      return 0;
    }
    const paired = await device();
    await send(paired.origin, endpoint, { action: "sync", inventory }, paired.token);
    process.stdout.write("Inventory synced to " + paired.origin + ".\n");
    return 0;
  }
  const paired = await device();
  if (command === "disconnect") {
    try { await send(paired.origin, endpoint, { action: "disconnect" }, paired.token); }
    catch (error) {
      // The workspace can revoke a device first. Local removal is then sufficient.
      if (!(error instanceof Error) || !error.message.includes("(HTTP 401)")) throw error;
    }
    await unlink(await stateFile());
    process.stdout.write("Device disconnected.\n");
  } else if (command === "device-status") {
    await send(paired.origin, endpoint, { action: "status" }, paired.token);
    process.stdout.write("Paired to " + paired.origin + " as " + paired.deviceId + ".\n");
  } else throw new Error("Unknown device command.");
  return 0;
}
