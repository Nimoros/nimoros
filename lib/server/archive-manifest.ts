import { createHash } from "node:crypto";
import type { ReadEntry } from "tar";
import { safeSourcePath, sensitivePath } from "../analysis/source";
import { manifestDigest, type FileDigest } from "../installed/digest";

/** Accumulate a scoped tree digest independently of language coverage. */
export function archiveManifest(scope: string) {
  const files: FileDigest[] = [];
  const names = new Set<string>();
  let bytesRead = 0;
  let complete = true;
  let archiveRoot = "";
  return {
    observe(entry: ReadEntry) {
      if (!complete) return;
      const [root, ...parts] = entry.path.replace(/\/$/, "").split("/");
      if (!archiveRoot) archiveRoot = root;
      if (root !== archiveRoot || !safeSourcePath(root)) { complete = false; return; }
      const path = parts.join("/");
      if (path === scope && entry.type === "Directory") return;
      if (scope && !path.startsWith(scope + "/")) return;
      const relative = scope ? path.slice(scope.length + 1) : path;
      if ((relative === ".git" && entry.type === "Directory") || relative.startsWith(".git/")) return;
      const key = relative.normalize("NFC").toLowerCase();
      const segments = relative.split("/");
      if (!safeSourcePath(relative) || /[:\uFFFD]/u.test(relative) || sensitivePath(relative) ||
          segments.some(part => /^(?:\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.git)$/i.test(part)) ||
          names.has(key) || names.size >= 4096 || segments.length > 33) {
        complete = false;
        return;
      }
      names.add(key);
      if (entry.type === "Directory") return;
      bytesRead += entry.size;
      if (entry.type !== "File" || entry.size > 4 * 1024 * 1024 || bytesRead > 16 * 1024 * 1024 || files.length >= 1024) {
        complete = false;
        return;
      }
      const hash = createHash("sha256");
      let size = 0;
      entry.on("data", (bytes: Buffer) => { size += bytes.length; hash.update(bytes); });
      entry.on("end", () => {
        if (size !== entry.size) complete = false;
        files.push({ path: relative, digest: hash.digest("hex") });
      });
    },
    digest() { return complete && files.some(file => file.path === "SKILL.md") ? manifestDigest(files) : undefined; },
  };
}
