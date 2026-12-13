import { createHash, randomBytes } from "node:crypto";
import { readStoredReport } from "../analysis/engine";
import { hasPartialCoverage } from "../evaluation";
import type { Decision, Report } from "../model";
import { WorkspaceError } from "./http";
import type { WorkspaceDatabase } from "./workspace-database";
import { WorkspaceStore } from "./workspace-store";

type Role = "editor" | "viewer";
const role = (value: unknown): value is Role => value === "editor" || value === "viewer";
const digest = (code: string) => createHash("sha256").update(code).digest("hex");
const missing = () => new WorkspaceError("This team or report is unavailable.", 404);
const repositoryReport = (report?: Report): report is Report => !!report &&
  report.provenance === "repository" && !report.importedFrom && report.execution === "completed" &&
  /^inspection-[a-f0-9]{32}$/.test(report.id) && /^github-[1-9]\d*$/.test(report.projectId);
const pageSize = 12;

function summary(report: Report) {
  return {
    id: report.id, repository: report.source, scope: report.scope, revision: report.revision,
    createdAt: report.createdAt, findings: report.findings.length, files: report.coverage.analyzedFiles.length,
    partial: hasPartialCoverage(report),
  };
}

async function membership(db: WorkspaceDatabase, member: string, id: string) {
  const [row] = await db.query("SELECT workspace,label,role FROM nimoros.team_members WHERE member=? AND id=?", [member, id]);
  if (!row || !role(row.role)) throw missing();
  return { workspace: String(row.workspace), label: String(row.label), role: row.role };
}

// Membership grants a separate, narrowly scoped review view. It never switches
// the browser's personal workspace or supplies the owner's ID to the client.
export class TeamStore {
  constructor(private db: WorkspaceDatabase, private now = Date.now) {}

  async list(workspace: string) {
    const rows = await this.db.query(
      "SELECT id,label,role,workspace FROM nimoros.team_members WHERE workspace=? OR member=? ORDER BY label,id",
      [workspace, workspace]);
    const [pending] = await this.db.query("SELECT count(*) AS n FROM nimoros.team_invites WHERE workspace=? AND expires_at>?",
      [workspace, new Date(this.now()).toISOString()]);
    const entries = (mine: boolean) => rows.filter(row => (row.workspace === workspace) === mine)
      .map(row => ({ id: String(row.id), label: String(row.label), role: row.role as Role }));
    return { members: entries(true), joined: entries(false), pending: Number(pending.n) };
  }

  async invite(workspace: string, label: unknown, access: unknown) {
    if (typeof label !== "string" || !label.trim() || label.length > 60 || !role(access)) {
      throw new WorkspaceError("Enter a teammate label and choose a role.", 400);
    }
    const code = randomBytes(24).toString("hex");
    const expiresAt = new Date(this.now() + 15 * 60_000).toISOString();
    return this.db.transaction(workspace, true, async db => {
      await db.query("DELETE FROM nimoros.team_invites WHERE workspace=? AND expires_at<=?",
        [workspace, new Date(this.now()).toISOString()]);
      await db.query("INSERT INTO nimoros.team_invites(workspace,token_hash,label,role,expires_at) VALUES(?,?,?,?,?)",
        [workspace, digest(code), label.trim(), access, expiresAt]);
      return { code, expiresAt };
    });
  }

  async join(member: string, code: unknown) {
    if (typeof code !== "string" || !/^[0-9a-f]{48}$/.test(code)) throw new WorkspaceError("Enter a valid invitation code.", 400);
    return this.db.transaction(member, true, async db => {
      const [invite] = await db.query(`DELETE FROM nimoros.team_invites WHERE token_hash=? AND expires_at>?
        RETURNING workspace,label,role`, [digest(code), new Date(this.now()).toISOString()]);
      if (!invite || invite.workspace === member) throw new WorkspaceError("This invitation is invalid, expired or already used.", 409);
      const id = randomBytes(16).toString("hex");
      const [result] = await db.query(`INSERT INTO nimoros.team_members(workspace,member,id,label,role)
        VALUES(?,?,?,?,?) ON CONFLICT(workspace,member) DO NOTHING RETURNING id`,
      [String(invite.workspace), member, id, String(invite.label), String(invite.role)]);
      if (!result) throw new WorkspaceError("You already have access to this workspace.", 409);
      return id;
    });
  }

  async change(workspace: string, action: unknown, id: unknown, access?: unknown) {
    return this.db.transaction(workspace, true, async db => {
      if (action === "cancel") {
        await db.query("DELETE FROM nimoros.team_invites WHERE workspace=?", [workspace]);
        return;
      }
      if (typeof id !== "string") throw missing();
      let rows;
      if (action === "role" && role(access)) {
        rows = await db.query("UPDATE nimoros.team_members SET role=? WHERE workspace=? AND id=? RETURNING id", [access, workspace, id]);
      } else if (action === "remove") {
        rows = await db.query("DELETE FROM nimoros.team_members WHERE workspace=? AND id=? RETURNING id", [workspace, id]);
      } else if (action === "leave") {
        rows = await db.query("DELETE FROM nimoros.team_members WHERE member=? AND id=? RETURNING id", [workspace, id]);
      } else throw new WorkspaceError("Choose a supported team action.", 400);
      if (!rows.length) throw missing();
    });
  }

  async reports(member: string, id: string, page: number) {
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw new WorkspaceError("Choose a valid page.", 400);
    const { workspace, role } = await membership(this.db, member, id);
    const rows = await this.db.query(`SELECT data FROM public.reports
      WHERE workspace=? AND id LIKE 'inspection-%' AND project LIKE 'github-%'
      ORDER BY created_at DESC,id LIMIT ? OFFSET ?`, [workspace, pageSize + 1, (page - 1) * pageSize]);
    return { page, role, more: rows.length > pageSize,
      items: rows.slice(0, pageSize).map(row => readStoredReport(row.data)).filter(repositoryReport).map(summary) };
  }

  async detail(member: string, id: string, reportId: string) {
    const { workspace, role } = await membership(this.db, member, id);
    const report = await new WorkspaceStore(this.db).report(workspace, reportId);
    if (!repositoryReport(report)) throw missing();
    const rows = await this.db.query("SELECT finding,data FROM nimoros.finding_reviews WHERE workspace=? AND report=?", [workspace, reportId]);
    const reviews = new Map(rows.map(row => [String(row.finding), JSON.parse(String(row.data)) as Decision]));
    return { role, report: summary(report), findings: report.findings.map(f => ({
      id: f.id, file: f.file, line: f.line, operation: f.operation, status: f.status, review: reviews.get(f.id),
    })) };
  }

  async review(member: string, input: Record<string, unknown>) {
    const { id, reportId, findingId, action, reason } = input;
    if (typeof id !== "string" || typeof reportId !== "string" || typeof findingId !== "string" || !findingId ||
      !["acknowledged", "changes-requested", "deferred"].includes(String(action))) {
      throw new WorkspaceError("Choose a finding and review decision.", 400);
    }
    const { workspace } = await membership(this.db, member, id);
    return this.db.transaction(workspace, true, async db => {
      // Recheck after acquiring the same owner lock as role changes and removals.
      const access = await membership(db, member, id);
      if (access.role !== "editor") throw new WorkspaceError("Only editors can review findings.", 403);
      const store = new WorkspaceStore(db);
      if (!repositoryReport(await store.report(workspace, reportId))) throw missing();
      await store.saveDecision(workspace, reportId, { action, reason }, findingId, "Team editor · " + access.label);
    });
  }
}

export type TeamAccess = Awaited<ReturnType<TeamStore["list"]>>;
export type TeamReports = Awaited<ReturnType<TeamStore["reports"]>>;
export type TeamDetail = Awaited<ReturnType<TeamStore["detail"]>>;
