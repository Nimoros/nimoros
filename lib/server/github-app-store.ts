import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { inspectionReport } from "../analysis/report";
import { evaluateCi, failedCi, type CiResult } from "../ci";
import type { GitHubBinding, GitHubCheckRecord, GitHubIntegrationState } from "../github-app";
import { parseRepositoryInput, parseRepositoryScope } from "../repository";
import { safeSourcePath, sensitivePath } from "../analysis/source";
import { parsePolicy } from "../validation";
import { githubConfiguration, openAppSession, verifyRepositoryInstallation } from "./github-app-client";
import { isRecord, WorkspaceError } from "./http";
import { runInspectionWorker } from "./worker";
import { getWorkspaceDatabase, type WorkspaceDatabase } from "./workspace-database";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const noBinding = () => new WorkspaceError("GitHub App binding unavailable in this workspace.", 404);
const positive = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f\d]{40}$/.test(value);
const checkFromRow = (row: Record<string, unknown>): GitHubCheckRecord => ({ ...JSON.parse(String(row.data)), status: row.status });

export function verifyGitHubSignature(bytes: Buffer, signature: string | null, secret: string | undefined) {
  if (!secret || Buffer.byteLength(secret) < 32) throw new WorkspaceError("GitHub App webhook secret is unavailable.", 503);
  if (!signature || !/^sha256=[a-f0-9]{64}$/.test(signature)) throw new WorkspaceError("Invalid GitHub signature.", 401);
  const digest = createHmac("sha256", secret).update(bytes).digest();
  if (!timingSafeEqual(digest, Buffer.from(signature.slice(7), "hex"))) throw new WorkspaceError("Invalid GitHub signature.", 401);
}

export class GithubAppStore {
  constructor(readonly db: WorkspaceDatabase, private now: () => number = Date.now, private operations = {
    verify: verifyRepositoryInstallation, open: openAppSession, scan: runInspectionWorker,
  }) {}
  private iso(delta = 0) { return new Date(this.now() + delta).toISOString(); }
  async list(workspace: string): Promise<GitHubIntegrationState> {
    const config = githubConfiguration();
    return this.db.transaction(workspace, false, async db => {
      const bindings = await db.query("SELECT data FROM nimoros.github_bindings WHERE workspace=? ORDER BY id", [workspace]);
      const checks = await db.query("SELECT data,status FROM nimoros.github_pr_checks WHERE workspace=? ORDER BY created_at DESC,id LIMIT 100", [workspace]);
      return { ...config, bindings: bindings.map(row => JSON.parse(String(row.data))), checks: checks.map(checkFromRow) };
    });
  }
  async code(workspace: string) {
    const code = randomBytes(18).toString("hex");
    const expiresAt = this.iso(10 * 60000);
    await this.db.transaction(workspace, true, db => db.query("INSERT INTO nimoros.github_bind_codes(workspace,code_hash,expires_at) VALUES(?,?,?) ON CONFLICT(workspace) DO UPDATE SET code_hash=excluded.code_hash,expires_at=excluded.expires_at", [workspace, hash(code), expiresAt]));
    return { code, expiresAt };
  }
  // Only the operator CLI can invoke this method. Installation identity is
  // independently verified with the app key before exchanging the workspace code.
  async bind(code: string, installation: number, repository: string) {
    if (!positive(installation) || !/^[a-f0-9]{36}$/.test(code)) throw new WorkspaceError("Invalid binding request.", 400);
    try { parseRepositoryInput("https://github.com/" + repository, ""); } catch { throw new WorkspaceError("Choose a valid GitHub owner/repository.", 400); }
    const digest = hash(code);
    const [candidate] = await this.db.query("SELECT workspace FROM nimoros.github_bind_codes WHERE code_hash=? AND expires_at>?", [digest, this.iso()]);
    if (!candidate) throw new WorkspaceError("Workspace code unavailable.", 401);
    const ws = String(candidate.workspace);
    const meta = await this.operations.verify(installation, repository);
    const id = "binding-" + randomBytes(12).toString("hex");
    const binding: GitHubBinding = { id, installation, repository: meta.repository, repositoryId: meta.repositoryId, scope: "", policyPath: ".nimoros/policy.json",
      enabled: true, failOnReview: true, failOnPartial: true };
    return this.db.transaction(ws, true, async db => {
      const [used] = await db.query("DELETE FROM nimoros.github_bind_codes WHERE workspace=? AND code_hash=? AND expires_at>? RETURNING workspace", [ws, digest, this.iso()]);
      if (!used) throw new WorkspaceError("Workspace code unavailable.", 401);
      const inserted = await db.query("INSERT INTO nimoros.github_bindings(workspace,id,installation_id,repository_id,data) VALUES(?,?,?,?,?) ON CONFLICT(installation_id,repository_id) DO NOTHING RETURNING id",
        [ws, id, String(installation), String(meta.repositoryId), JSON.stringify(binding)]);
      if (!inserted.length) throw new WorkspaceError("This installation repository already has a binding.", 409);
      return binding;
    });
  }
  async settings(workspace: string, args: Record<string, unknown>) {
    if (typeof args.id !== "string") throw noBinding();
    const id = args.id;
    return this.db.transaction(workspace, true, async db => {
      const [row] = await db.query("SELECT data FROM nimoros.github_bindings WHERE workspace=? AND id=?", [workspace, id]);
      if (!row) throw noBinding();
      if (args.action === "disconnect") {
        await db.query("DELETE FROM nimoros.github_pr_checks WHERE workspace=? AND binding=?", [workspace,id]);
        await db.query("DELETE FROM nimoros.github_bindings WHERE workspace=? AND id=?", [workspace,id]);
        return;
      }
      if (args.action !== "settings" || typeof args.scope !== "string" || typeof args.policyPath !== "string" ||
        !safeSourcePath(args.policyPath) || sensitivePath(args.policyPath) || !args.policyPath.endsWith(".json") ||
        typeof args.enabled !== "boolean" || typeof args.failOnReview !== "boolean" || typeof args.failOnPartial !== "boolean") throw new WorkspaceError("Invalid GitHub App settings.", 400);
      let scope: string;
      try { scope = parseRepositoryScope(args.scope); } catch { throw new WorkspaceError("Choose a relative skill directory.", 400); }
      const binding: GitHubBinding = JSON.parse(String(row.data));
      const updated = { ...binding, scope, policyPath: args.policyPath, enabled: args.enabled, failOnPartial: args.failOnPartial, failOnReview: args.failOnReview };
      if (JSON.stringify(binding) === JSON.stringify(updated)) return;
      await db.query("UPDATE nimoros.github_bindings SET data=? WHERE workspace=? AND id=?", [JSON.stringify(updated), workspace,id]);
      await db.query("UPDATE nimoros.github_pr_checks SET status='superseded',lease_token=NULL,lease_until=NULL WHERE workspace=? AND binding=? AND status IN ('running','queued')", [workspace,id]);
    });
  }
  async receive(event: string, delivery: string, body: unknown) {
    if (!/^[\w-]{8,100}$/.test(delivery)) throw new WorkspaceError("Invalid GitHub delivery identifier.", 400);
    if (event === "ping") return { accepted: true };
    if (!isRecord(body) || !isRecord(body.installation) || !positive(body.installation.id)) throw new WorkspaceError("Invalid GitHub event metadata.", 400);
    if (event !== "pull_request" || !["opened", "synchronize", "reopened", "ready_for_review"].includes(String(body.action))) return { accepted: false };
    const { repository, pull_request: pr } = body;
    if (!isRecord(repository) || !positive(repository.id) || !isRecord(pr) || !positive(pr.number) || !isRecord(pr.base) || !isRecord(pr.head) ||
      !isRecord(pr.base.repo) || pr.base.repo.id !== repository.id || !sha(pr.base.sha) || !sha(pr.head.sha)) throw new WorkspaceError("Invalid pull request metadata.", 400);
    const [row] = await this.db.query("SELECT workspace,id FROM nimoros.github_bindings WHERE installation_id=? AND repository_id=?", [String(body.installation.id), String(repository.id)]);
    if (!row) return { accepted: false };
    const workspace = String(row.workspace), number = pr.number, base = pr.base.sha, head = pr.head.sha;
    return this.db.transaction(workspace, true, async db => {
      const [bindingRow] = await db.query("SELECT data FROM nimoros.github_bindings WHERE workspace=? AND id=?", [workspace, String(row.id)]);
      if (!bindingRow) return { accepted: false };
      const binding: GitHubBinding = JSON.parse(String(bindingRow.data));
      const saved = await db.query("INSERT INTO nimoros.github_deliveries(delivery,workspace,received_at) VALUES(?,?,?) ON CONFLICT(delivery) DO NOTHING RETURNING delivery", [delivery,workspace,this.iso()]);
      if (!saved.length) throw new WorkspaceError("Duplicate GitHub delivery.", 409);
      if (!binding.enabled) return { accepted: false };
      const id = "check-" + hash(JSON.stringify([binding.id, number, head, base, binding.policyPath, binding.scope, binding.failOnReview, binding.failOnPartial])).slice(0,32);
      const job: GitHubCheckRecord = { id, bindingId: binding.id, repository: binding.repository, number, head, base, createdAt: this.iso(), status: "queued", outcome: null, summary: "Waiting for the GitHub App worker.", checkUrl: null };
      await db.query("INSERT INTO nimoros.github_pr_checks(workspace,id,binding,status,created_at,attempts,due_at,data) VALUES(?,?,?,'queued',?,0,?,?) ON CONFLICT(workspace,id) DO NOTHING",
        [workspace, id, binding.id, job.createdAt, job.createdAt, JSON.stringify(job)]);
      return { accepted: true };
    });
  }
  private async claim() {
    return this.db.transaction("nimoros.github.scheduler", true, async db => {
      const active = await db.query("SELECT binding FROM nimoros.github_pr_checks WHERE status='running' AND lease_until>?", [this.iso()]);
      const available = Math.max(0, 2 - active.length);
      if (!available) return [];
      const busy = new Set(active.map(row => String(row.binding)));
      const rows = await db.query("SELECT * FROM nimoros.github_pr_checks WHERE (status='queued' AND due_at<=?) OR (status='running' AND (lease_until IS NULL OR lease_until<=?)) ORDER BY created_at,id LIMIT 100", [this.iso(),this.iso()]);
      const claims = [];
      for (const row of rows) {
        if (claims.length >= available) break;
        if (busy.has(String(row.binding))) continue;
        const workspace = String(row.workspace), job = checkFromRow(row), token = randomUUID();
        const [claimed] = await db.query("UPDATE nimoros.github_pr_checks SET status='running',lease_token=?,lease_until=?,attempts=attempts+1 WHERE workspace=? AND id=? AND ((status='queued' AND due_at<=?) OR (status='running' AND (lease_until IS NULL OR lease_until<=?))) RETURNING attempts",
          [token, this.iso(5 * 60000), workspace,job.id,this.iso(),this.iso()]);
        if (claimed) {
          claims.push({workspace,job,token,attempt: Number(claimed.attempts)});
          busy.add(String(row.binding));
        }
      }
      return claims;
    });
  }
  async tick() {
    const claims = await this.claim();
    return Promise.all(claims.map(async ({ workspace, job, token, attempt }) => {
      async function setStatus(db: WorkspaceDatabase, status: GitHubCheckRecord["status"], due: string) {
        job.status = status;
        await db.query("UPDATE nimoros.github_pr_checks SET data=?,status=?,lease_token=NULL,lease_until=NULL,due_at=? WHERE workspace=? AND id=? AND lease_token=?",
          [JSON.stringify(job), status, due, workspace, job.id, token]);
        return status;
      }
      const owned = async () => {
        const [row] = await this.db.query(`SELECT b.data FROM nimoros.github_bindings b JOIN nimoros.github_pr_checks c ON c.workspace=b.workspace AND c.binding=b.id
          WHERE c.workspace=? AND c.id=? AND c.lease_token=? AND c.lease_until>? AND c.status='running'`, [workspace,job.id,token,this.iso()]);
        const binding = row && JSON.parse(String(row.data)) as GitHubBinding;
        if (!binding?.enabled) throw new WorkspaceError("GitHub check lease superseded.",409);
        return binding;
      };
      try {
        const binding = await owned();
        const session = await this.operations.open(binding);
        const current = async () => {
          const pr = await session.head(job.number);
          return pr.open && pr.head === job.head && pr.base === job.base;
        };
        if (!await current()) { job.summary = "Pull request moved or closed."; return setStatus(this.db,"superseded",this.iso()); }
        let result: CiResult;
        try {
          const policy = parsePolicy(await session.policy(job.base));
          const [before, after, lines] = await Promise.all([session.archive(job.base),session.archive(job.head),session.changed(job.number)]);
          const make = async (input: typeof before, revision: string) => inspectionReport({
            id: revision, projectId: binding.id, name: binding.repository, source: "https://github.com/" + binding.repository,
            version: revision.slice(0,12), provenance: "repository", revision,
          }, await this.operations.scan(input, AbortSignal.timeout(16000)), policy);
          const [baseline,candidate] = await Promise.all([make(before,job.base),make(after,job.head)]);
          result = evaluateCi(candidate, baseline, binding, lines);
        } catch {
          result = failedCi();
        }
        // Validate the authoritative GitHub PR again after analysis, independently
        // of webhook delivery order. Reports are always attached to this exact SHA.
        if (!await current()) { job.summary = "Pull request moved or closed."; return setStatus(this.db,"superseded",this.iso()); }
        await owned();
        const renewed = await this.db.query("UPDATE nimoros.github_pr_checks SET lease_until=? WHERE workspace=? AND id=? AND lease_token=? AND status='running' AND lease_until>? RETURNING id",
          [this.iso(5*60000),workspace,job.id,token,this.iso()]);
        if (!renewed.length) return "superseded";
        job.checkUrl = await session.report(job.head, job.id, result);
        job.outcome = result.outcome; job.summary = result.summary;
        return setStatus(this.db, result.outcome === "technical-failure" ? "failed" : "completed", this.iso());
      } catch (error) {
        if (error instanceof WorkspaceError && error.status === 409) return "superseded";
        job.outcome = "technical-failure";
        job.summary = error instanceof WorkspaceError && [401,403].includes(error.status)
          ? "GitHub denied access. Check installation membership and app permissions." : "GitHub reporting failed. Check repository access and worker configuration.";
        return setStatus(this.db, attempt >= 3 ? "failed" : "queued", this.iso(60000 * attempt));
      }
    }));
  }
}
export function getGithubAppStore() { return new GithubAppStore(getWorkspaceDatabase()); }
