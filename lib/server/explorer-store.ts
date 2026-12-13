import { createHash, randomBytes } from "node:crypto";
import type { ExplorerFilters, ExplorerResults, PublicSnapshot } from "../explorer";
import { readStoredReport } from "../analysis/engine";
import { inspectionReport } from "../analysis/report";
import type { Report } from "../model";
import { buildPublicProjection, publicEngine, type PublicProjection } from "../public-projection";
import { parseRepositoryInput } from "../repository";
import { downloadRevision, resolvePinnedRepository, type RepositorySource, type ResolvedRevision } from "./github";
import { WorkspaceError } from "./http";
import { runInspectionWorker } from "./worker";
import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";

const publicId = /^pub-[a-f0-9]{32}$/;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const absent = () => new WorkspaceError("Publication unavailable.", 404);
const missingPreview = () => new WorkspaceError("Preview expired, changed or already confirmed. Open a new preview.", 409);

async function ownedReport(db: WorkspaceDatabase, workspace: string, id: string): Promise<Report> {
  if (!/^inspection-[a-f0-9]{32}$/.test(id)) throw absent();
  const [row] = await db.query("SELECT data FROM public.reports WHERE workspace=? AND id=?", [workspace,id]);
  if (!row) throw absent();
  const report = readStoredReport(row.data);
  if (report.id !== id || report.provenance !== "repository" || report.importedFrom || report.execution !== "completed" ||
    !/^github-[1-9]\d*$/.test(report.projectId) || !report.revision || !/^[a-f0-9]{40}$/.test(report.revision)) {
    throw new WorkspaceError("Only completed first-party public GitHub snapshots can be published.",422);
  }
  try { parseRepositoryInput(report.source, report.revision); } catch { throw new WorkspaceError("Unsupported public repository source.",422); }
  return report;
}
type Acquisition = {
  resolve: (repository:string,revision:string,signal:AbortSignal) => Promise<ResolvedRevision>;
  download: (identity:ResolvedRevision,scope:string,signal:AbortSignal) => Promise<RepositorySource>;
  scan: typeof runInspectionWorker;
};
const publicAcquisition: Acquisition = {
  resolve: (repo,ref,signal) => resolvePinnedRepository(repo,ref,signal,true),
  download: (revision,scope,signal) => downloadRevision(revision,scope,signal,revision.revision,true),
  scan: runInspectionWorker,
};
function readProjection(data: unknown): PublicProjection {
  const projection = JSON.parse(String(data)) as PublicProjection;
  return { ...projection, engine: publicEngine(projection.engine) };
}
function rowSnapshot(row: Record<string,unknown>): PublicSnapshot {
  return { ...readProjection(row.data), id:String(row.id), publishedAt:String(row.published_at) };
}
export class ExplorerStore {
  constructor(readonly db: WorkspaceDatabase, private acquire: Acquisition = publicAcquisition, private now = Date.now) {}
  private iso(delta = 0) { return new Date(this.now() + delta).toISOString(); }
  private async pin(report:Report, signal:AbortSignal) {
    const value = await this.acquire.resolve(report.source, report.revision!, signal);
    if (value.revision !== report.revision || value.project.id !== report.projectId ||
      value.repository.toLowerCase() !== report.source.toLowerCase()) throw new WorkspaceError("Public repository or commit identity changed.",422);
    return value;
  }
  async ownership(workspace: string, reportId: string) {
    const [row] = await this.db.query("SELECT public_id FROM nimoros.explorer_owners WHERE workspace=? AND report=?", [workspace,reportId]);
    return { id: row ? String(row.public_id) : null };
  }
  async preview(workspace: string, reportId: string) {
    const token = randomBytes(32).toString("hex"), key = hash(token);
    const expiresAt = this.iso(10*60000), id = "pub-" + randomBytes(16).toString("hex");
    const original = await this.db.transaction(workspace,true,async db => {
      const report = await ownedReport(db,workspace,reportId);
      if ((await db.query("SELECT public_id FROM nimoros.explorer_owners WHERE workspace=? AND report=?", [workspace,reportId])).length) {
        throw new WorkspaceError("This workspace already published this report.",409);
      }
      await db.query(`INSERT INTO nimoros.explorer_previews(workspace,report,token_hash,expires_at,public_id,data) VALUES(?,?,?,?,?,'')
        ON CONFLICT(workspace,report) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,public_id=excluded.public_id,data=''`,
        [workspace,reportId,key,expiresAt,id]);
      return report;
    });
    try {
      const signal = AbortSignal.timeout(60000);
      const identity = await this.pin(original,signal);
      const source = await this.acquire.download(identity, original.scope ?? "",signal);
      if (source.project.id !== original.projectId || source.revision !== original.revision || (source.scope ?? "") !== (original.scope ?? "") ||
        (original.manifestDigest && original.manifestDigest !== source.manifestDigest)) throw new WorkspaceError("Public archive does not match the inspected snapshot.",422);
      const publicScan = await this.acquire.scan(source, signal);
      const generated = inspectionReport({ id:original.id, projectId:identity.project.id, source:identity.repository, name:identity.project.name,
        scope:original.scope, revision:identity.revision, version:identity.revision.slice(0,12), provenance:"repository" }, publicScan, null, this.iso());
      let snapshot: PublicProjection;
      try { snapshot = buildPublicProjection(generated); }
      catch { throw new WorkspaceError("The repository identity, directory or scan metadata is outside the public projection rules.",422); }
      const written = await this.db.query("UPDATE nimoros.explorer_previews SET data=? WHERE workspace=? AND report=? AND token_hash=? AND expires_at>? RETURNING public_id",
        [JSON.stringify(snapshot),workspace,reportId,key,this.iso()]);
      if (!written.length) throw missingPreview();
      return { token,expiresAt,snapshot:{ ...snapshot,id } };
    } catch (error) {
      await this.db.query("DELETE FROM nimoros.explorer_previews WHERE workspace=? AND report=? AND token_hash=?", [workspace,reportId,key]);
      throw error;
    }
  }
  async publish(workspace:string, token: string) {
    if (!/^[a-f0-9]{64}$/.test(token)) throw missingPreview();
    const key = hash(token);
    const [preview] = await this.db.query("SELECT report FROM nimoros.explorer_previews WHERE workspace=? AND token_hash=? AND data<>'' AND expires_at>?", [workspace,key,this.iso()]);
    if (!preview) throw missingPreview();
    const reportId = String(preview.report);
    const report = await ownedReport(this.db,workspace,reportId);
    await this.pin(report,AbortSignal.timeout(25000));
    return this.db.transaction(workspace,true,async db => {
      const [challenge] = await db.query("DELETE FROM nimoros.explorer_previews WHERE workspace=? AND report=? AND token_hash=? AND expires_at>? AND data<>'' RETURNING data,public_id", [workspace,reportId,key,this.iso()]);
      if (!challenge) throw missingPreview();
      const projection = readProjection(challenge.data);
      const id = String(challenge.public_id);
      await db.query("INSERT INTO nimoros.explorer_snapshots(id,repository,directory,revision,scanned_at,published_at,severity,coverage,data) VALUES(?,?,?,?,?,?,?,?,?)",
        [id,projection.repository.toLowerCase(),projection.directory,projection.commit,projection.scannedAt,this.iso(),projection.severity,projection.coverage,JSON.stringify(projection)]);
      await db.query("INSERT INTO nimoros.explorer_owners(workspace,report,public_id) VALUES(?,?,?)", [workspace,reportId,id]);
      for (const [kind,values] of Object.entries({ permission:projection.permissions, credential:projection.credentialCategories, domain:projection.domains })) {
        for (const value of new Set(values as string[])) {
          await db.query("INSERT INTO nimoros.explorer_facets(snapshot,kind,value) VALUES(?,?,?)", [id,kind,value.toLowerCase()]);
        }
      }
      return { id };
    });
  }
  async withdraw(workspace:string,id:string) {
    if (!publicId.test(id)) throw absent();
    return this.db.transaction(workspace,true,async db => {
      const [owned] = await db.query("SELECT report FROM nimoros.explorer_owners WHERE workspace=? AND public_id=?", [workspace,id]);
      if (!owned) throw absent();
      await db.query("DELETE FROM nimoros.explorer_previews WHERE workspace=? AND report=?", [workspace,String(owned.report)]);
      await db.query("DELETE FROM nimoros.explorer_snapshots WHERE id=?", [id]);
    });
  }
  async snapshot(id:string) {
    if (!publicId.test(id)) return null;
    const [row] = await this.db.query("SELECT id,published_at,data FROM nimoros.explorer_snapshots WHERE id=?", [id]);
    return row ? rowSnapshot(row) : null;
  }
  async detail(id:string) {
    if (!publicId.test(id)) return null;
    return this.db.transaction(undefined,false,async db => {
      const [row] = await db.query("SELECT id,repository,directory,published_at,data FROM nimoros.explorer_snapshots WHERE id=?", [id]);
      if (!row) return null;
      const rows = await db.query("SELECT id,published_at,data FROM nimoros.explorer_snapshots WHERE repository=? AND directory=? ORDER BY scanned_at DESC,id LIMIT 100", [String(row.repository),String(row.directory)]);
      return { snapshot:rowSnapshot(row),timeline:rows.map(rowSnapshot) };
    });
  }
  async compare(before:string,after:string) {
    if (!publicId.test(before) || !publicId.test(after) || before === after) return null;
    const rows = await this.db.query("SELECT id,repository,directory,published_at,data FROM nimoros.explorer_snapshots WHERE id IN (?,?)", [before,after]);
    if (rows.length !== 2 || rows[0].repository !== rows[1].repository || rows[0].directory !== rows[1].directory) return null;
    return { before:rowSnapshot(rows.find(row=>row.id===before)!),after:rowSnapshot(rows.find(row=>row.id===after)!) };
  }
  async search(filters: ExplorerFilters = {}): Promise<ExplorerResults> {
    const clauses:string[] = [];
    const values:(string|number)[] = [];
    const pageSize = 20;
    const page = /^[1-9]\d{0,5}$/.test(filters.page ?? "") ? Number(filters.page) : 1;
    const like = (s:string) => "%" + s.trim().toLowerCase().replace(/[!%_]/g,"!$&") + "%";
    for (const text of Object.values(filters)) if (typeof text !== "string" || text.length > 512) throw new WorkspaceError("Filter exceeds its limit.",400);
    if (filters.q?.trim()) {
      clauses.push("(s.repository LIKE ? ESCAPE '!' OR LOWER(s.directory) LIKE ? ESCAPE '!' OR s.revision LIKE ? ESCAPE '!')");
      const term=like(filters.q); values.push(term,term,term);
    }
    if (filters.repository?.trim()) { clauses.push("s.repository LIKE ? ESCAPE '!'"); values.push(like(filters.repository)); }
    for (const key of ["severity","coverage"] as const) if (filters[key]) { clauses.push("s."+key+"=?"); values.push(filters[key]!); }
    for (const kind of ["permission","credential","domain"] as const) if (filters[kind]?.trim()) {
      clauses.push("EXISTS (SELECT 1 FROM nimoros.explorer_facets f WHERE f.snapshot=s.id AND f.kind=? AND f.value=?)");
      values.push(kind,filters[kind]!.trim().toLowerCase());
    }
    if (filters.since) {
      const since = new Date(filters.since + "T00:00:00.000Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(filters.since) || !Number.isFinite(since.getTime()) || since.toISOString().slice(0, 10) !== filters.since) {
        throw new WorkspaceError("Choose a valid scan date.", 400);
      }
      clauses.push("s.scanned_at>=?"); values.push(since.toISOString());
    }
    const from = " FROM nimoros.explorer_snapshots s" + (clauses.length ? " WHERE "+clauses.join(" AND ") : "");
    return this.db.transaction(undefined,false,async db => {
      const [count] = await db.query("SELECT count(*) AS n"+from,values);
      const rows=await db.query("SELECT s.id,s.published_at,s.data"+from+" ORDER BY s.scanned_at DESC,s.id LIMIT ? OFFSET ?",[...values,pageSize,(page-1)*pageSize]);
      return { snapshots:rows.map(rowSnapshot),total:Number(count.n),page,pageSize };
    });
  }
}
export const getExplorerStore = () => new ExplorerStore(getWorkspaceDatabase());
