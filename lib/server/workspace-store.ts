import { createHash, randomBytes } from "node:crypto";
import { compareReports } from "../evaluation";
import { completeActivity, reportPageSize, summarizeReport, type WorkspaceIndex } from "../workspace-index";
import { policyDigest } from "../installed/policy-proof";
import { engineHashKey, findingsForImportId, readStoredReport } from "../analysis/engine";
import { inspectionEngine, inspectionReport, inspectionRuleset } from "../analysis/report";
import type { AccessBaseline, Decision, InspectionInput, InspectionJob, JobStatus, Policy, PolicyVersion, Project, Report, SavedComparison, WorkspaceActivity, WorkspaceSnapshot } from "../model";
import { isDecision, isPolicy, isWorkspaceSettings, normalizePolicy, parseReport } from "../validation";
import { activeJob, comparableReports, defaultSettings, initialPolicy, isDemoReport, reportScopeKey } from "../workspace";
import type { RepositorySource } from "./github";
import { WorkspaceError } from "./http";
import type { RepositoryScan } from "./scan";
import { legacyArchive } from "./legacy";
import { createWorkspaceDatabase, getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";

function idFor(prefix: string, identity: unknown) {
  return `${prefix}-${createHash("sha256").update(JSON.stringify(identity)).digest("hex").slice(0, 32)}`;
}

export class WorkspaceStore {
  private readonly db: WorkspaceDatabase;

  constructor(source?: string | WorkspaceDatabase) {
    this.db = typeof source === "object" ? source : createWorkspaceDatabase(source);
  }

  close() {
    return this.db.close();
  }

  private transaction<T>(workspace: string, work: (store: WorkspaceStore) => Promise<T>, write = true) {
    return this.db.transaction(workspace, write, connection => work(new WorkspaceStore(connection)));
  }

  async hasWorkspace(id: string) {
    if (!/^[a-f0-9]{64}$/.test(id)) return false;
    const rows = await this.db.query("SELECT id FROM nimoros.workspaces WHERE id = ?", [id]);
    return rows.length > 0;
  }

  async workspace(requested?: string) {
    if (requested && await this.hasWorkspace(requested)) return requested;
    const id = randomBytes(32).toString("hex");
    await this.db.query("INSERT INTO nimoros.workspaces (id) VALUES (?)", [id]);
    return id;
  }

  async snapshot(workspace: string): Promise<WorkspaceSnapshot> {
    return (await this.readSnapshot(workspace, false)).workspace;
  }

  async index(workspace: string, since: string | null = null): Promise<WorkspaceIndex | { unchanged: true }> {
    const scope = idFor("view", workspace);
    if (since) {
      const [row] = await this.db.query("SELECT revision FROM nimoros.workspaces WHERE id=?", [workspace]);
      if (row && since === scope + "." + row.revision) return { unchanged: true };
    }
    return this.readSnapshot(workspace, true);
  }

  async reportPage(workspace: string, scope: string, after: string, limit: number) {
    if (scope !== idFor("view", workspace)) throw new WorkspaceError("Workspace changed. Reload this page.", 409);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > reportPageSize || after.length > 512) {
      throw new WorkspaceError("Invalid page size or cursor.", 400);
    }
    return this.transaction(workspace, async store => {
      const [cursor] = after ? await store.db.query("SELECT created_at FROM public.reports WHERE workspace=? AND id=?", [workspace, after]) : [];
      if (after && !cursor) throw new WorkspaceError("The report list changed. Refresh the workspace.", 409);
      const stamp = String(cursor?.created_at ?? "");
      const rows = await store.db.query(`SELECT id,data FROM public.reports WHERE workspace=?
        ${after ? "AND (created_at<? OR (created_at=? AND id>?))" : ""}
        ORDER BY created_at DESC,id LIMIT ?`, [workspace, ...(after ? [stamp,stamp,after] : []), limit + 1]);
      return { reports: rows.slice(0,limit).map(row => summarizeReport(readStoredReport(row.data))),
        next: rows.length > limit ? String(rows[limit - 1].id) : null };
    }, false);
  }

  private async readSnapshot(workspace: string, compact: boolean): Promise<WorkspaceIndex> {
    return this.transaction(workspace, async store => {
      const [[workspaceRow], projectRows, reportRows, policyRows, reviewRows, [saved], activityRows, jobRows, comparisonRows, baselineRows] = await Promise.all([
        store.db.query("SELECT revision FROM nimoros.workspaces WHERE id = ?", [workspace]),
        store.db.query("SELECT data, policy FROM nimoros.projects WHERE workspace = ? ORDER BY id", [workspace]),
        store.db.query(`SELECT id, created_at, decision${compact ? "" : ", data"} FROM public.reports WHERE workspace = ? ORDER BY created_at DESC, id`, [workspace]),
        store.db.query("SELECT project, data, saved_at FROM nimoros.policy_versions WHERE workspace = ? ORDER BY version DESC", [workspace]),
        store.db.query("SELECT report, finding, data FROM nimoros.finding_reviews WHERE workspace = ?", [workspace]),
        store.db.query("SELECT data FROM nimoros.workspace_preferences WHERE workspace = ?", [workspace]),
        store.db.query("SELECT id, data, created_at FROM nimoros.workspace_activity WHERE workspace = ? ORDER BY created_at DESC, id DESC LIMIT 300", [workspace]),
        store.db.query("SELECT data FROM nimoros.scan_jobs WHERE workspace = ? ORDER BY updated_at DESC LIMIT 30", [workspace]),
        store.db.query("SELECT data FROM nimoros.comparisons WHERE workspace = ? ORDER BY created_at DESC LIMIT 100", [workspace]),
        store.db.query(`SELECT r.project, b.report, b.selected_at FROM nimoros.access_baselines b
          JOIN public.reports r ON r.workspace = b.workspace AND r.id = b.report
          WHERE b.workspace = ? ORDER BY b.selected_at DESC, b.report`, [workspace]),
      ]);
      const revision = Number(workspaceRow?.revision ?? 0);
      const projects: Project[] = [];
      const reports: Report[] = [];
      const policies: WorkspaceSnapshot["policies"] = {};
      const decisions: WorkspaceSnapshot["decisions"] = {};
      const policyHistory: WorkspaceSnapshot["policyHistory"] = {};
      const findingDecisions: WorkspaceSnapshot["findingDecisions"] = {};
      for (const row of projectRows) {
        const project = JSON.parse(row.data as string) as Project;
        projects.push(project);
        if (project.repository) policies[project.id] = row.policy ? JSON.parse(row.policy as string) : initialPolicy;
      }
      for (const row of reportRows) {
        if (!compact) reports.push(readStoredReport(row.data));
        if (row.decision) decisions[String(row.id)] = JSON.parse(row.decision as string);
      }
      projects.sort((a, b) => a.name.localeCompare(b.name));
      for (const row of policyRows) {
        const versions = policyHistory[row.project as string] ??= [];
        versions.push({ policy: JSON.parse(row.data as string), savedAt: row.saved_at as string | null });
      }
      for (const row of reviewRows) {
        const items = findingDecisions[row.report as string] ??= {};
        Object.defineProperty(items, row.finding as string, { value: JSON.parse(row.data as string), enumerable: true });
      }
      const settings = saved ? { ...defaultSettings, ...JSON.parse(saved.data as string) } : defaultSettings;
      const activity = activityRows.map(row => ({ ...JSON.parse(row.data as string), id: String(row.id), createdAt: row.created_at }) as WorkspaceActivity);
      const jobs = jobRows.map(row => JSON.parse(row.data as string) as InspectionJob);
      const comparisons = comparisonRows.map(row => JSON.parse(row.data as string) as SavedComparison);
      const baselines = baselineRows.map(row => ({ projectId: String(row.project), reportId: String(row.report), selectedAt: String(row.selected_at) }));
      return {
        scope: idFor("view", workspace),
        reportKeys: compact ? reportRows.map(row => [String(row.id), String(row.created_at)] as [string, string]) : [],
        workspace: { revision, projects, reports, policies, decisions, policyHistory, settings,
          activity: compact ? activity : completeActivity(activity, reports), jobs, findingDecisions, comparisons, baselines },
      };
    }, false);
  }

  private async project(workspace: string, id: string) {
    const [row] = await this.db.query("SELECT data, policy FROM nimoros.projects WHERE workspace = ? AND id = ?", [workspace, id]);
    if (!row) return undefined;
    return { project: JSON.parse(row.data as string) as Project, policy: row.policy ? JSON.parse(row.policy as string) as Policy : initialPolicy };
  }

  async report(workspace: string, id: string) {
    const [row] = await this.db.query("SELECT data FROM public.reports WHERE workspace = ? AND id = ?", [workspace, id]);
    return row ? readStoredReport(row.data) : undefined;
  }

  private async putProject(workspace: string, project: Project) {
    await this.db.query(`
      INSERT INTO nimoros.projects (workspace, id, data) VALUES (?, ?, ?)
      ON CONFLICT (workspace, id) DO UPDATE SET data = excluded.data
    `, [workspace, project.id, JSON.stringify(project)]);
  }

  private async advance(workspace: string) {
    await this.db.query("UPDATE nimoros.workspaces SET revision = revision + 1 WHERE id = ?", [workspace]);
  }

  private async event(workspace: string, data: Omit<WorkspaceActivity, "id" | "createdAt">) {
    await this.db.query("INSERT INTO nimoros.workspace_activity (workspace, created_at, data) VALUES (?, ?, ?)", [workspace, new Date().toISOString(), JSON.stringify(data)]);
  }

  private async rememberPolicy(workspace: string, projectId: string, policy: Policy, savedAt: string | null = null) {
    await this.db.query(`INSERT INTO nimoros.policy_versions (workspace, project, version, data, saved_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT (workspace, project, version) DO NOTHING`,
      [workspace, projectId, policy.version, JSON.stringify(policy), savedAt]);
  }

  async createProject(workspace: string, project: Project) {
    return this.transaction(workspace, async store => {
      const existing = await store.project(workspace, project.id);
      if (existing) return existing.project;
      await store.putProject(workspace, project);
      await store.rememberPolicy(workspace, project.id, initialPolicy, new Date().toISOString());
      await store.event(workspace, { kind: "project-created", label: project.name, projectId: project.id });
      await store.advance(workspace);
      return project;
    });
  }

  async updateProject(workspace: string, id: string, name: string, description: string, archived: boolean) {
    if (!name.trim() || name.length > 120 || description.length > 500) throw new WorkspaceError("Enter a name and a description of up to 500 characters.", 400);
    return this.transaction(workspace, async store => {
      const entry = await store.project(workspace, id);
      if (!entry) throw new WorkspaceError("Project not found.", 404);
      const project = { ...entry.project, name: name.trim(), description: description.trim(), archived };
      await store.putProject(workspace, project);
      await store.event(workspace, { kind: "project-updated", label: project.name, projectId: id, detail: archived ? "Archived" : "Project details saved" });
      await store.advance(workspace);
      return project;
    });
  }

  private async putReport(workspace: string, report: Report, decision: Decision | null = null) {
    await this.db.query("INSERT INTO public.reports (workspace, id, project, created_at, data, decision) VALUES (?, ?, ?, ?, ?, ?)",
      [workspace, report.id, report.projectId, report.createdAt, JSON.stringify(report), decision ? JSON.stringify(decision) : null]);
    await this.advance(workspace);
    return report;
  }

  private async version(workspace: string, projectId: string, version: number): Promise<PolicyVersion | undefined> {
    const [row] = await this.db.query("SELECT data, saved_at FROM nimoros.policy_versions WHERE workspace = ? AND project = ? AND version = ?", [workspace, projectId, version]);
    return row && { policy: JSON.parse(row.data as string), savedAt: row.saved_at as string | null };
  }

  private async writeInspection(workspace: string, source: RepositorySource, scan: RepositoryScan, version?: number, recordReuse = false): Promise<Report> {
    const existing = await this.project(workspace, source.project.id);
    const project = existing ? { ...source.project, ...existing.project, repository: source.project.repository, ref: source.project.ref } : source.project;
    await this.putProject(workspace, project);
    const current = existing?.policy ?? initialPolicy;
    await this.rememberPolicy(workspace, project.id, current);
    const policy = version === undefined || version === current.version ? current : (await this.version(workspace, project.id, version))?.policy;
    if (!policy) throw new WorkspaceError("The selected policy version does not belong to this project.", 404);
    const id = idFor("inspection", [project.id, source.revision, source.scope ?? "", policy.version, engineHashKey(inspectionEngine), inspectionRuleset]);
    const recorded = await this.report(workspace, id);
    if (recorded) {
      // A new job still needs a completion event when the report is unchanged.
      if (recordReuse) await this.event(workspace, { kind: "report-recorded", label: recorded.name,
        projectId: recorded.projectId, reportId: id, detail: recorded.version + " · Existing report" });
      await this.advance(workspace);
      return recorded;
    }
    const shortRevision = source.revision.slice(0, 8);
    const pinned = /^[a-f0-9]{4,40}$/i.test(source.ref) && source.revision.startsWith(source.ref.toLowerCase());
    const report = inspectionReport({
      id,
      projectId: project.id,
      name: project.name,
      source: source.project.repository,
      version: pinned ? `Commit ${shortRevision}` : `${source.ref} · ${shortRevision}`,
      revision: source.revision,
      requestedRef: source.requestedRef ?? source.ref,
      scope: source.scope,
      provenance: "repository",
    }, scan, policy);
    if (source.manifestDigest) report.manifestDigest = source.manifestDigest;
    await this.event(workspace, { kind: "report-recorded", label: project.name, projectId: project.id, reportId: id, detail: report.version });
    return this.putReport(workspace, report);
  }

  async saveInspection(workspace: string, source: RepositorySource, scan: RepositoryScan, version?: number): Promise<Report> {
    return this.transaction(workspace, store => store.writeInspection(workspace, source, scan, version));
  }

  async reviewedManifest(workspace: string, reportId: string, digest: string) {
    const [row] = await this.db.query("SELECT data, decision FROM public.reports WHERE workspace = ? AND id = ?", [workspace, reportId]);
    if (row?.decision) {
      const report = readStoredReport(row.data);
      const decision = JSON.parse(String(row.decision)) as Decision;
      if (report.provenance === "repository" && report.execution === "completed" && report.manifestDigest === digest &&
          report.revision && report.policy && decision.action === "acknowledged" && decision.recordedAt) {
        return { digest, reportId, source: report.source, directory: report.scope || "", revision: report.revision,
          policyVersion: report.policy.version, policyDigest: policyDigest(report.policy),
          engine: report.engine, ruleset: report.ruleset, reviewedAt: decision.recordedAt };
      }
    }
    throw new WorkspaceError("No accepted repository report matches this manifest in the paired workspace.", 404);
  }

  async saveZipInspection(workspace: string, filename: string, digest: string, scan: RepositoryScan): Promise<Report> {
    return this.transaction(workspace, async store => {
      const projectId = idFor("zip-project", filename);
      const name = filename.replace(/\.zip$/i, "").trim() || "Uploaded archive";
      const id = idFor("inspection", [projectId, digest, initialPolicy, engineHashKey(inspectionEngine), inspectionRuleset]);
      const existing = await store.report(workspace, id);
      if (existing) return existing;
      if (!(await store.project(workspace, projectId))) {
        await store.putProject(workspace, { id: projectId, name, description: "Inspections of " + filename });
      }
      const report = inspectionReport({
        id, projectId, name, source: filename, provenance: "zip", digest, version: "Snapshot " + digest.slice(0, 12),
      }, scan, initialPolicy);
      await store.event(workspace, { kind: "report-recorded", label: name, projectId, reportId: id, detail: report.version });
      return store.putReport(workspace, report);
    });
  }

  async importReport(workspace: string, json: string): Promise<Report> {
    let result: ReturnType<typeof parseReport>;
    try {
      result = parseReport(json);
    } catch (error) {
      throw new WorkspaceError(error instanceof Error ? error.message : "The report could not be imported.", 400);
    }
    const { report, decision, findingDecisions } = result;
    const identity = report.importedFrom ?? { reportId: report.id, projectId: report.projectId, provenance: report.provenance };
    const projectId = idFor("imported-project", [identity.projectId, report.source]);
    const id = idFor("imported", [identity, report.createdAt, report.source, findingsForImportId(report), report.policy]);
    return this.transaction(workspace, async store => {
      const recorded = await store.report(workspace, id);
      if (recorded) return recorded;
      if (!(await store.project(workspace, projectId))) {
        await store.putProject(workspace, { id: projectId, name: report.name, description: "Imported inspection reports", archived: isDemoReport(report) });
      }
      await store.event(workspace, { kind: "report-imported", label: report.name, projectId, reportId: id, detail: report.version });
      const imported = await store.putReport(workspace, { ...report, id, projectId, provenance: "imported", importedFrom: identity }, decision);
      for (const [finding, entry] of Object.entries(findingDecisions)) {
        await store.db.query("INSERT INTO nimoros.finding_reviews (workspace, report, finding, data) VALUES (?, ?, ?, ?)", [workspace, id, finding, JSON.stringify(entry)]);
      }
      return imported;
    });
  }

  async savePolicy(workspace: string, projectId: string, candidate: unknown): Promise<Policy> {
    if (!isPolicy(candidate)) throw new WorkspaceError("Enter valid policy settings before saving.", 400);
    return this.transaction(workspace, async store => {
      const entry = await store.project(workspace, projectId);
      if (!entry?.project.repository) throw new WorkspaceError("Repository project not found.", 404);
      if (entry.policy.version !== candidate.version) {
        throw new WorkspaceError("A newer policy version is available. Reload it before saving.", 409);
      }
      await store.rememberPolicy(workspace, projectId, entry.policy);
      const policy = normalizePolicy({ ...candidate, version: entry.policy.version + 1 });
      await store.db.query("UPDATE nimoros.projects SET policy = ? WHERE workspace = ? AND id = ?", [JSON.stringify(policy), workspace, projectId]);
      await store.rememberPolicy(workspace, projectId, policy, new Date().toISOString());
      await store.event(workspace, { kind: "policy-saved", label: policy.name, projectId, detail: `Version ${policy.version}` });
      await store.advance(workspace);
      return policy;
    });
  }

  async saveDecision(workspace: string, reportId: string, candidate: unknown, findingId?: string, actor = "Workspace reviewer") {
    if (!isDecision(candidate)) throw new WorkspaceError("Choose a decision and enter a reason of 1 to 4,000 characters.", 400);
    const decision: Decision = { action: candidate.action, reason: candidate.reason.trim(), actor, recordedAt: new Date().toISOString() };
    if (candidate.action === "suppressed") {
      if (!findingId) throw new WorkspaceError("Select a specific finding to suppress.", 400);
      if (candidate.expiresAt) {
        if (Date.parse(candidate.expiresAt) <= Date.now()) throw new WorkspaceError("Choose an expiry in the future.", 400);
        decision.expiresAt = candidate.expiresAt;
      }
    }
    await this.transaction(workspace, async store => {
      const report = await store.report(workspace, reportId);
      if (!report) throw new WorkspaceError("Report not found.", 404);
      if (findingId) {
        if (!report.findings.some(finding => finding.id === findingId)) throw new WorkspaceError("Finding not found.", 404);
        await store.db.query(`INSERT INTO nimoros.finding_reviews (workspace, report, finding, data) VALUES (?, ?, ?, ?)
          ON CONFLICT (workspace, report, finding) DO UPDATE SET data = excluded.data`, [workspace, reportId, findingId, JSON.stringify(decision)]);
      } else {
        await store.db.query("UPDATE public.reports SET decision = ? WHERE workspace = ? AND id = ?", [JSON.stringify(decision), workspace, reportId]);
      }
      await store.event(workspace, { kind: "decision-saved", label: report.name, projectId: report.projectId, reportId, detail: decision.action });
      await store.advance(workspace);
    });
  }

  async saveSettings(workspace: string, candidate: unknown) {
    if (!isWorkspaceSettings(candidate)) throw new WorkspaceError("Choose supported workspace preferences.", 400);
    const { theme, motion, density, pageSize, exportFormat } = candidate;
    const settings = { theme, motion, density, pageSize, exportFormat };
    await this.transaction(workspace, async store => {
      await store.db.query(`INSERT INTO nimoros.workspace_preferences (workspace, data) VALUES (?, ?)
        ON CONFLICT (workspace) DO UPDATE SET data = excluded.data`, [workspace, JSON.stringify(settings)]);
      await store.advance(workspace);
    });
    return settings;
  }

  async recordExport(workspace: string, reportId: string, format: string) {
    await this.transaction(workspace, async store => {
      const report = await store.report(workspace, reportId);
      if (!report) throw new WorkspaceError("Report not found.", 404);
      await store.event(workspace, { kind: "report-exported", label: report.name, projectId: report.projectId, reportId, detail: format });
      await store.advance(workspace);
    });
  }

  private async baselineScope(workspace: string, projectId: string, reportId: string) {
    const report = await this.report(workspace, reportId);
    if (!report || report.projectId !== projectId) throw new WorkspaceError("Choose a saved report from this project.", 404);
    if (isDemoReport(report) || report.execution !== "completed") throw new WorkspaceError("Choose a completed project inspection as the baseline.", 400);
    const key = reportScopeKey(report);
    const [current] = await this.db.query("SELECT report, selected_at FROM nimoros.access_baselines WHERE workspace = ? AND scope_key = ?", [workspace, key]);
    return { report, key, current };
  }

  async setBaseline(workspace: string, projectId: string, reportId: string, expectedReportId: string | null): Promise<AccessBaseline> {
    return this.transaction(workspace, async store => {
      const { report, key, current } = await store.baselineScope(workspace, projectId, reportId);
      if (current?.report === reportId) return { projectId, reportId, selectedAt: String(current.selected_at) };
      if ((current?.report ?? null) !== expectedReportId) throw new WorkspaceError("The access baseline changed. Review the current selection and try again.", 409);
      const selectedAt = new Date().toISOString();
      await store.db.query(`INSERT INTO nimoros.access_baselines (workspace, scope_key, report, selected_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (workspace, scope_key) DO UPDATE SET report = excluded.report, selected_at = excluded.selected_at`, [workspace, key, reportId, selectedAt]);
      await store.event(workspace, { kind: "baseline-selected", label: report.name, projectId, reportId, detail: report.version });
      await store.advance(workspace);
      return { projectId, reportId, selectedAt };
    });
  }

  async removeBaseline(workspace: string, projectId: string, reportId: string) {
    await this.transaction(workspace, async store => {
      const { report, key, current } = await store.baselineScope(workspace, projectId, reportId);
      if (!current) return;
      if (current.report !== reportId) throw new WorkspaceError("The access baseline changed. Review the current selection and try again.", 409);
      await store.db.query("DELETE FROM nimoros.access_baselines WHERE workspace = ? AND scope_key = ?", [workspace, key]);
      await store.event(workspace, { kind: "baseline-removed", label: report.name, projectId, reportId, detail: report.version });
      await store.advance(workspace);
    });
  }

  async saveComparison(workspace: string, beforeId: string, afterId: string) {
    return this.transaction(workspace, async store => {
      const before = await store.report(workspace, beforeId);
      const after = await store.report(workspace, afterId);
      if (!before || !after || beforeId === afterId || !comparableReports(before, after)) {
        throw new WorkspaceError("Choose two saved snapshots from the same project and source scope.", 400);
      }
      const id = idFor("comparison", [beforeId, afterId]);
      const [existing] = await store.db.query("SELECT data FROM nimoros.comparisons WHERE workspace = ? AND id = ?", [workspace, id]);
      if (existing) return JSON.parse(existing.data as string) as SavedComparison;
      const comparison = { id, beforeId, afterId, createdAt: new Date().toISOString(), difference: compareReports(before, after) };
      await store.db.query("INSERT INTO nimoros.comparisons (workspace, id, data, created_at) VALUES (?, ?, ?, ?)", [workspace, id, JSON.stringify(comparison), comparison.createdAt]);
      await store.event(workspace, { kind: "comparison-saved", label: after.name, projectId: after.projectId, reportId: after.id, detail: `${before.version} → ${after.version}` });
      await store.advance(workspace);
      return comparison;
    });
  }

  async migrateLegacy(workspace: string, snapshots: string[]) {
    const archive = legacyArchive(snapshots);
    return this.transaction(workspace, async store => {
      let changes = 0;
      for (const { project, policies, reports } of archive) {
        if (!(await store.project(workspace, project.id))) {
          await store.putProject(workspace, project);
          changes++;
        }
        for (const policy of policies) await store.rememberPolicy(workspace, project.id, policy);
        for (const { report, decision } of reports) {
          if (await store.report(workspace, report.id)) continue;
          await store.putReport(workspace, report, decision);
          changes++;
        }
      }
      if (changes) {
        await store.event(workspace, { kind: "archive-migrated", label: "Historical sample workspace recovered" });
        await store.advance(workspace);
      }
      return changes;
    });
  }

  async job(workspace: string, id: string): Promise<InspectionJob | undefined> {
    const [row] = await this.db.query("SELECT data FROM nimoros.scan_jobs WHERE workspace = ? AND id = ?", [workspace, id]);
    return row ? JSON.parse(row.data as string) as InspectionJob : undefined;
  }

  async enqueue(workspace: string, key: string, input: InspectionInput, origin: "manual" | "monitor" = "manual") {
    return this.transaction(workspace, async store => {
      // Watch jobs are exclusively owned by the monitor's generation and lease.
      const id = idFor(origin === "monitor" ? "watch-scan" : "scan", key);
      const existing = await store.job(workspace, id);
      if (existing) {
        if (existing.repository !== input.repository || existing.ref !== input.ref || existing.scope !== input.scope || existing.policyVersion !== input.policyVersion) {
          throw new WorkspaceError("This inspection key already belongs to a different request.", 409);
        }
        return existing;
      }
      const [pending] = await store.db.query("SELECT COUNT(*) AS count FROM nimoros.scan_jobs WHERE workspace = ? AND status IN ('queued','fetching','parsing','evaluating','generating')", [workspace]);
      if (Number(pending?.count ?? 0) >= 5) throw new WorkspaceError("Finish or cancel an active inspection before adding another.", 429);
      const job: InspectionJob = { ...input, id, status: "queued", updatedAt: new Date().toISOString() };
      await store.db.query("INSERT INTO nimoros.scan_jobs (workspace, id, status, updated_at, data) VALUES (?, ?, ?, ?, ?)", [workspace, id, job.status, job.updatedAt, JSON.stringify(job)]);
      await store.event(workspace, { kind: "inspection-started", label: input.repository, repository: input.repository, ref: input.ref, detail: "Queued" });
      await store.advance(workspace);
      return job;
    });
  }

  private async writeJob(workspace: string, job: InspectionJob, status: JobStatus, details: Partial<Pick<InspectionJob, "error" | "reportId" | "projectId">> = {}) {
    const next = { ...job, ...details, status, updatedAt: new Date().toISOString() };
    await this.db.query("UPDATE nimoros.scan_jobs SET status = ?, updated_at = ?, data = ? WHERE workspace = ? AND id = ?", [status, next.updatedAt, JSON.stringify(next), workspace, job.id]);
    if (!activeJob(status)) {
      await this.db.query("DELETE FROM nimoros.inspection_runs WHERE workspace=? AND job=?", [workspace, job.id]);
    }
    await this.advance(workspace);
    return next;
  }

  async transitionJob(workspace: string, id: string, from: JobStatus, to: JobStatus) {
    return this.transaction(workspace, async store => {
      const job = await store.job(workspace, id);
      return job?.status === from ? store.writeJob(workspace, job, to) : undefined;
    });
  }

  async finishJob(workspace: string, id: string, source: RepositorySource, scan: RepositoryScan) {
    return this.transaction(workspace, async store => {
      const job = await store.job(workspace, id);
      if (job?.status !== "generating") return undefined;
      const report = await store.writeInspection(workspace, source, scan, job.policyVersion, true);
      return store.writeJob(workspace, job, "completed", { reportId: report.id, projectId: report.projectId });
    });
  }

  async stopJob(workspace: string, id: string, status: "failed" | "cancelled", error?: string, staleOnly = false) {
    return this.transaction(workspace, async store => {
      const job = await store.job(workspace, id);
      if (!job) throw new WorkspaceError("Inspection job not found.", 404);
      if (!activeJob(job.status) || (staleOnly && (job.status === "queued" || Date.now() - Date.parse(job.updatedAt) < 60_000))) return job;
      const next = await store.writeJob(workspace, job, status, error ? { error } : {});
      await store.event(workspace, { kind: status === "failed" ? "inspection-failed" : "inspection-cancelled",
        label: job.repository, repository: job.repository, ref: job.ref, detail: error });
      return next;
    });
  }
}

let store: WorkspaceStore | undefined;
export function getWorkspaceStore() {
  store ??= new WorkspaceStore(getWorkspaceDatabase());
  return store;
}
