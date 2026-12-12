import { inventoryLimit } from "../installed/inventory";
import { isRecord, readBytes, WorkspaceError } from "./http";

export async function readInventoryRequest(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    throw new WorkspaceError("Send an inventory action as JSON.", 415);
  }
  const bytes = await readBytes(request, inventoryLimit + 1024, "Inventory exceeds the 2 MiB limit.");
  try {
    const body: unknown = JSON.parse(bytes.toString());
    if (isRecord(body)) return body;
  } catch { /* Send the same bounded error for an invalid document or shape. */ }
  throw new WorkspaceError("Send a valid inventory action.", 400);
}

export function deviceBearer(request: Request) {
  const value = request.headers.get("authorization");
  if (!value?.startsWith("Bearer ")) throw new WorkspaceError("A paired device credential is required.", 401);
  return value.slice(7);
}
