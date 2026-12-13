import { enforceLimit } from "@/lib/server/rate-limit";
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { readBytes, WorkspaceError } from "@/lib/server/http";
import { requireSameOrigin, requireWorkspace, workspaceFailure, workspaceHeaders } from "@/lib/server/workspace-request";
import { getWorkspaceStore } from "@/lib/server/workspace-store";
import { runInspectionWorker } from "@/lib/server/worker";
import { readZipSource, zipUploadLimit } from "@/lib/server/zip";

const activeUploads = new Set<string>();
const uploadLimitMessage = "Choose a ZIP file of up to 16 MiB.";

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const workspace = await requireWorkspace(request);
    await enforceLimit(request, "zip", workspace);
    const type = request.headers.get("content-type") ?? "";
    if (type.split(";")[0].trim().toLowerCase() !== "multipart/form-data") {
      throw new WorkspaceError("Upload a ZIP file using multipart form data.", 415);
    }
    if (activeUploads.has(workspace) || activeUploads.size >= 3) {
      throw new WorkspaceError("Another ZIP inspection is running. Try again when it finishes.", 429);
    }
    activeUploads.add(workspace);
    try {
      // Limit the stream before parsing multipart, including a small allowance for its headers.
      const bytes = await readBytes(request, zipUploadLimit + 64 * 1024, uploadLimitMessage);
      let form: FormData;
      try {
        form = await new Response(new Uint8Array(bytes), { headers: { "Content-Type": type } }).formData();
      } catch {
        throw new WorkspaceError("The file upload could not be read. Choose the ZIP again.", 400);
      }
      const uploads = form.getAll("file");
      const file = uploads[0];
      if (uploads.length !== 1 || !(file instanceof File)) throw new WorkspaceError("Choose one .zip file.", 400);
      const filename = file.name.split(/[\\/]/).pop()?.trim();
      if (!filename || !/\.zip$/i.test(filename) || filename.length > 255 || /[\u0000-\u001f\u007f]/u.test(filename)) {
        throw new WorkspaceError("Choose a file with a valid .zip filename.", 400);
      }
      if (file.size > zipUploadLimit) throw new WorkspaceError(uploadLimitMessage, 413);
      const archive = Buffer.from(await file.arrayBuffer());
      const source = await readZipSource(archive);
      const scan = await runInspectionWorker(source, request.signal);
      const digest = createHash("sha256").update(archive).digest("hex");
      const report = await getWorkspaceStore().saveZipInspection(workspace, filename, digest, scan);
      return NextResponse.json({ reportId: report.id }, { headers: workspaceHeaders });
    } finally {
      activeUploads.delete(workspace);
    }
  } catch (error) {
    return workspaceFailure(error);
  }
}
