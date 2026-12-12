import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { captureSkill, type Capture, type ManifestEntry } from "./manifest";
import { safeSourcePath } from "../analysis/source";
import { manifestDigest } from "./digest";
import type { Policy } from "../model";

export interface LocalApproval {
  id: string; directory: string; digest: string; approvedAt: string; reportId: string;
  source: string | null; relativeDirectory: string | null; revision: string | null;
  policyVersion: number | null; engine: string; ruleset: string; files: ManifestEntry[];
  policy?: Policy;
  web?: { reviewedAt: string; reportId: string; policyDigest?: string };
}

export function within(root: string, target: string) {
  const path = relative(root, target);
  return !path || (!isAbsolute(path) && path !== ".." && !path.startsWith("../") && !path.startsWith("..\\"));
}

export class LocalState {
  readonly database: DatabaseSync;
  readonly path: string;
  readonly key: Buffer;
  constructor(settingsDirectory: string, roots: string[]) {
    const requested = resolve(settingsDirectory);
    // A newly created directory must also be checked through its existing parents.
    let ancestor = requested;
    while (!existsSync(ancestor) && ancestor !== dirname(ancestor)) ancestor = dirname(ancestor);
    const canonical = resolve(realpathSync(ancestor), relative(ancestor, requested));
    if (roots.some(root => within(root, canonical) || within(canonical, root))) {
      throw new Error("Choose a private NIMOROS_STATE_DIR outside the inspected roots.");
    }
    mkdirSync(canonical, { recursive: true, mode: 0o700 });
    const stat = lstatSync(canonical);
    if (!stat.isDirectory() || (stat.mode & 0o077) || (process.getuid && stat.uid !== process.getuid())) {
      throw new Error("The local state directory must be owned by you with mode 0700.");
    }
    this.path = canonical;
    const file = join(canonical, "approval.sqlite");
    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      const target = file + suffix;
      const info = lstatSync(target, { throwIfNoEntry: false });
      if (info && (!info.isFile() || info.nlink !== 1 || (info.mode & 0o077) || (process.getuid && info.uid !== process.getuid()))) {
        throw new Error("The local approval database has unsafe permissions or links.");
      }
    }
    if (!existsSync(file)) {
      try { writeFileSync(file, "", { flag: "wx", mode: 0o600 }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    }
    this.database = new DatabaseSync(file);
    this.database.exec(`
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY, value BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY, record TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS approved_files(id TEXT NOT NULL, path TEXT NOT NULL, bytes BLOB NOT NULL, mode INTEGER NOT NULL, PRIMARY KEY(id,path));
      CREATE TABLE IF NOT EXISTS restores(id TEXT PRIMARY KEY, backup TEXT NOT NULL, stage TEXT NOT NULL, digest TEXT NOT NULL, owner_pid INTEGER NOT NULL DEFAULT 0);
    `);
    if (!this.database.prepare("PRAGMA table_info(restores)").all().some(row => row.name === "owner_pid")) {
      this.database.exec("ALTER TABLE restores ADD COLUMN owner_pid INTEGER NOT NULL DEFAULT 0");
    }
    this.database.prepare("INSERT OR IGNORE INTO settings VALUES('identity',?)").run(randomBytes(32));
    const row = this.database.prepare("SELECT value FROM settings WHERE name='identity'").get()!;
    this.key = Buffer.from(row.value as Uint8Array);
  }
  static directory() { return process.env.NIMOROS_STATE_DIR || join(homedir(), ".nimoros"); }
  id(path: string) { return "local-" + createHmac("sha256", this.key).update(path).digest("hex").slice(0, 32); }
  approval(id: string): LocalApproval | undefined {
    const value = this.database.prepare("SELECT record FROM approvals WHERE id=?").get(id);
    if (value) return JSON.parse(String(value.record));
  }
  approvals(): LocalApproval[] {
    return this.database.prepare("SELECT record FROM approvals ORDER BY id").all().map(row => JSON.parse(String(row.record)));
  }
  approve(approval: LocalApproval, captured: Capture) {
    if (!captured.digest || captured.digest !== approval.digest) throw new Error("The manifest is incomplete or changed.");
    this.database.exec("BEGIN IMMEDIATE");
    try {
      if (this.database.prepare("SELECT 1 FROM restores WHERE id=?").get(approval.id)) throw new Error("Recover the pending restore first.");
      // A fresh approval begins a new permission epoch even when the bytes have
      // reverted to a previously approved digest since the last runtime session.
      if (this.database.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='runtime_grant_contexts'").get()) {
        this.database.prepare("DELETE FROM runtime_grants WHERE skill_id=?").run(approval.id);
        this.database.prepare("DELETE FROM runtime_grant_contexts WHERE skill_id=?").run(approval.id);
      }
      this.database.prepare("INSERT OR REPLACE INTO approvals VALUES(?,?)").run(approval.id, JSON.stringify(approval));
      this.database.prepare("DELETE FROM approved_files WHERE id=?").run(approval.id);
      const insert = this.database.prepare("INSERT INTO approved_files VALUES(?,?,?,?)");
      for (const item of captured.files) insert.run(approval.id, item.path, item.bytes, item.mode);
      this.database.exec("COMMIT");
    } catch (error) { this.database.exec("ROLLBACK"); throw error; }
  }
  restore(approval: LocalApproval, currentDigest: string | null, confirmed: boolean, recover = false) {
    const { directory, id, digest } = approval;
    const parent = dirname(directory);
    if (realpathSync(parent) !== parent || within(directory, this.path) || within(this.path, directory)) throw new Error("Restore location changed.");
    const pending = this.database.prepare("SELECT * FROM restores WHERE id=?").get(id);
    if (pending) {
      if (Number(pending.owner_pid) > 0 && Number(pending.owner_pid) !== process.pid) {
        try { process.kill(Number(pending.owner_pid), 0); throw new Error("An active restore owns the recovery journal."); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
      }
      if (!recover || !confirmed) throw new Error("An interrupted restore needs restore --recover --confirm.");
      const backup = String(pending.backup);
      if (dirname(backup) !== parent || !basename(backup).startsWith(".nimoros-backup-")) throw new Error("Invalid recovery destination.");
      if (!existsSync(directory) && existsSync(backup)) renameSync(backup, directory);
      if (!existsSync(directory)) throw new Error("The backup could not be recovered.");
      const stage = String(pending.stage);
      if (dirname(stage) === parent && basename(stage).startsWith(".nimoros-restore-") &&
        existsSync(stage) && realpathSync(stage) === stage && captureSkill(stage).digest === String(pending.digest)) {
        rmSync(stage, { recursive: true });
      }
      this.database.prepare("DELETE FROM restores WHERE id=?").run(id);
      return { outcome: "recovered", backup: basename(backup), digest: captureSkill(directory).digest };
    }
    if (recover) throw new Error("There is no interrupted restore.");
    const exists = existsSync(directory);
    const current = exists ? captureSkill(directory) : null;
    if ((current && (!current.digest || current.skippedGit)) || (current?.digest ?? null) !== currentDigest) {
      throw new Error("Restore requires an unchanged, fully readable target without excluded entries.");
    }
    if (!confirmed) return { outcome: "preview", approvedDigest: digest, currentDigest, files: approval.files.length };
    if (currentDigest === digest) return { outcome: "matches", digest };
    const rows = this.database.prepare("SELECT path,bytes,mode FROM approved_files WHERE id=? ORDER BY path").all(id);
    const files = rows.map(row => {
      const path = String(row.path);
      if (!safeSourcePath(path) || isAbsolute(path)) throw new Error("Invalid recovery manifest.");
      const bytes = Buffer.from(row.bytes as Uint8Array);
      return { path, bytes, digest: createHash("sha256").update(bytes).digest("hex"), mode: Number(row.mode) & 0o777 };
    });
    if (manifestDigest(files) !== digest || !files.some(item => item.path === "SKILL.md")) throw new Error("Approved bytes are unavailable or no longer verify.");
    const backup = join(parent, ".nimoros-backup-" + randomUUID());
    const stage = mkdtempSync(join(parent, ".nimoros-restore-"));
    for (const item of files) {
      const path = join(stage, item.path);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, item.bytes, { flag: "wx", mode: 0o600 });
      chmodSync(path, item.mode);
    }
    if (captureSkill(stage).digest !== digest) throw new Error("Staged restore did not verify.");
    this.database.prepare("INSERT INTO restores(id,backup,stage,digest,owner_pid) VALUES(?,?,?,?,?)").run(id, backup, stage, digest, process.pid);
    this.database.exec("BEGIN IMMEDIATE");
    try {
      if (this.approval(id)?.digest !== digest) throw new Error("Approval changed during restore.");
      if (exists && captureSkill(directory).digest !== currentDigest) throw new Error("Target changed during restore.");
      if (exists) renameSync(directory, backup);
      if (existsSync(directory)) throw new Error("Restore target changed.");
      renameSync(stage, directory);
      if (captureSkill(directory).digest !== digest) throw new Error("Restored content failed final verification.");
      this.database.prepare("DELETE FROM restores WHERE id=?").run(id);
      this.database.exec("COMMIT");
      return { outcome: "restored", digest, backup: exists ? basename(backup) : null };
    } catch (error) {
      this.database.exec("ROLLBACK");
      if (existsSync(backup) && !existsSync(directory)) renameSync(backup, directory);
      throw error;
    }
  }
}
