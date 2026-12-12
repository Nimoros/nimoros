import { createHash } from "node:crypto";
import { safeSourcePath } from "../analysis/source";

export interface FileDigest {
  path: string;
  digest: string;
}

/** Hash original bytes per file. NFC and UTF-8 ordering apply only to names. */
export function manifestDigest(files: readonly FileDigest[]): string {
  const seen = new Set<string>();
  const entries = files.map(file => {
    const path = file.path.normalize("NFC");
    const key = path.toLowerCase();
    if (!safeSourcePath(path) || !/^[a-f0-9]{64}$/.test(file.digest) || seen.has(key)) {
      throw new Error("The manifest contains an invalid or ambiguous file entry.");
    }
    seen.add(key);
    return { name: Buffer.from(path, "utf8"), digest: Buffer.from(file.digest, "hex") };
  });
  entries.sort((a, b) => Buffer.compare(a.name, b.name));
  const hash = createHash("sha256").update("nimoros-manifest-v1\0");
  for (const entry of entries) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(entry.name.length);
    hash.update(length).update(entry.name).update(entry.digest);
  }
  return hash.digest("hex");
}
