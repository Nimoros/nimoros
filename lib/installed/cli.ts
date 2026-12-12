import { lstatSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { exportJson } from "../export";
import { parsePolicy } from "../validation";
import { captureSkill, manifestChanges, readBoundedFile } from "./manifest";
import { LocalState, within, type LocalApproval } from "./local-state";
import { discover, layouts, skillRoots } from "./local-discovery";
import { checkExternalLock, inspectCapture, inventoryPath, localSkillName, projectGitIdentity } from "./local-inspection";
import { fetchReviewedApproval, runDeviceCli } from "./device-cli";
import { inventoryRequest, parseInventory, type InstalledSkill, type Inventory } from "./inventory";

import { installedHelp } from "./commands";

function approvedWebRecord(input: unknown, digest: string, reportId: string) {
  if (!input || typeof input !== "object" || !("approval" in input) || !input.approval || typeof input.approval !== "object") throw new Error("Invalid approval response.");
  const data = input.approval as Record<string, unknown>;
  if (data.digest !== digest || data.reportId !== reportId || typeof data.source !== "string" ||
    !/^https:\/\/github\.com\/[A-Za-z0-9-]+\/[\w.-]+$/.test(data.source) ||
    typeof data.directory !== "string" || (data.directory && data.directory !== "." && !/^(?:[\w.-]+\/)*[\w.-]+$/.test(data.directory)) ||
    data.directory.split("/").includes("..") || typeof data.revision !== "string" || !/^[a-f0-9]{40}$/.test(data.revision) ||
    (data.policyVersion !== null && (!Number.isSafeInteger(data.policyVersion) || Number(data.policyVersion) < 1)) ||
    (data.policyDigest !== undefined && (typeof data.policyDigest !== "string" || !/^[a-f0-9]{64}$/.test(data.policyDigest))) ||
    typeof data.engine !== "string" || typeof data.ruleset !== "string" || !data.engine || !data.ruleset ||
    typeof data.reviewedAt !== "string" || !Number.isFinite(Date.parse(data.reviewedAt))) throw new Error("Invalid reviewed manifest or approval metadata.");
  return { reportId, source: data.source, relativeDirectory: data.directory || ".", revision: data.revision,
    engine: data.engine, ruleset: data.ruleset, policyVersion: data.policyVersion as number | null, reviewedAt: data.reviewedAt,
    web: { reviewedAt: data.reviewedAt, reportId, ...(typeof data.policyDigest === "string" && {policyDigest: data.policyDigest}) } };
}

function exitStatus(command: string, inventory: Inventory) {
  if (command === "verify") {
    if (inventory.skills.some(item => item.integrity === "modified" || item.integrity === "missing")) return 4;
    if (inventory.skills.some(item => item.issues?.includes("missing-approval"))) return 5;
  }
  if (inventory.issues?.length || inventory.skills.some(item => item.coverage !== "complete" ||
    item.issues?.some(issue => issue !== "missing-approval"))) return 3;
  return 0;
}

export async function runInstalled(args: string[], workerEntry: URL) {
  const [command, ...rest] = args;
  if (rest.includes("--help") || rest.includes("-h")) { process.stdout.write(installedHelp); return 0; }
  if (["pair", "sync", "device-status", "disconnect"].includes(command)) return runDeviceCli(args);
  const { values } = parseArgs({ args: rest, options: {
    path: { type: "string", multiple: true }, global: { type: "boolean" }, json: { type: "boolean" },
    out: { type: "string" }, digest: { type: "string" }, confirm: { type: "boolean" }, policy: { type: "string" },
    "from-report": { type: "string" }, watch: { type: "boolean" }, recover: { type: "boolean" },
  } });
  if (command === "roots") {
    process.stdout.write(JSON.stringify({ layouts, overrides: values.path ?? [], personalRoots: Boolean(values.global) }, null, 2) + "\n");
    return 0;
  }
  if (values.watch && (command !== "verify" || values.out)) throw new Error("Use verify --watch without an output file.");
  const mutation = command === "approve" || command === "restore";
  if (mutation && values.path?.length !== 1) throw new Error("Choose one exact skill directory with --path.");
  if (values["from-report"] && (command !== "approve" || !values.confirm || !/^[\w-]{1,100}$/.test(values["from-report"]))) throw new Error("Use approve --from-report with an explicit confirmation.");
  const configured = skillRoots(values.path ?? [], Boolean(values.global));
  const roots = configured.map(root => {
    try { return join(realpathSync(dirname(root.path)), basename(root.path)); }
    catch { return resolve(root.path); }
  });
  const state = new LocalState(LocalState.directory(), roots);
  function output(value: string) {
    if (values.out) writeFileSync(values.out, value + "\n", { flag: "wx", mode: 0o600 });
    else process.stdout.write(value + "\n");
  }
  const policy = values.policy ? parsePolicy(readBoundedFile(resolve(values.policy), 2 * 1024 * 1024).toString("utf8")) : null;
  const runOnce = async () => {
    if (command === "restore") {
      const path = roots[0];
      const approval = state.approval(state.id(path));
      if (!approval) throw new Error("No local approval for this directory.");
      const current = lstatSync(path, { throwIfNoEntry: false }) ? captureSkill(path) : null;
      const result = state.restore(approval, current?.digest ?? null, Boolean(values.confirm), Boolean(values.recover));
      output(JSON.stringify({ ...result, changes: manifestChanges(approval.files, current?.files ?? []) }, null, 2));
      return 0;
    }
    const discovery = discover(configured);
    const observedAt = new Date().toISOString();
    const deadline = Date.now() + 120000;
    const inventory: Inventory = { kind: "nimoros-inventory", schemaVersion: 1, observedAt, skills: [], issues: discovery.issues };
    if (mutation && (discovery.skills.length !== 1 || discovery.skills[0].path !== roots[0])) throw new Error("Choose a directory containing a regular SKILL.md.");
    for (const skill of discovery.skills) {
      if (Date.now() > deadline) { inventory.issues!.push("limit"); break; }
      const id = state.id(skill.path);
      const prior = state.approval(id);
      const captured = captureSkill(skill.path);
      const lock = checkExternalLock(skill, captured, process.cwd());
      const git = "source" in lock && lock.source ? undefined : projectGitIdentity(skill, realpathSync(process.cwd()));
      const entry: InstalledSkill = {
        id, name: localSkillName(skill, captured), agents: skill.agents, scope: skill.scope, digest: captured.digest,
        integrity: !prior || !captured.digest ? "unverified" : captured.digest === prior.digest ? "matches" : "modified",
        coverage: "unknown", observedAt, issues: [...captured.issues], externalLock: lock.externalLock as InstalledSkill["externalLock"],
        sourceConfidence: lock.sourceConfidence as InstalledSkill["sourceConfidence"],
      };
      if ("source" in lock && typeof lock.source === "string") entry.source = lock.source;
      if ("directory" in lock && typeof lock.directory === "string") entry.directory = lock.directory === "." ? "." : inventoryPath(lock.directory);
      if (git) {
        entry.source = git.source;
        entry.directory = git.directory === "." ? "." : inventoryPath(git.directory);
        entry.sourceConfidence = "git-metadata";
      }
      if (!prior) entry.issues!.push("missing-approval");
      if (prior && captured.digest) {
        const changes = manifestChanges(prior.files, captured.files);
        entry.changes = { added: changes.added.map(inventoryPath), removed: changes.removed.map(inventoryPath), changed: changes.changed.map(inventoryPath) };
      }
      try {
        const { report, policyResult, coverage } = await inspectCapture(captured, id, skill, workerEntry, observedAt, policy);
        entry.coverage = coverage as InstalledSkill["coverage"];
        entry.policyResult = policyResult as InstalledSkill["policyResult"];
        entry.analyzedAt = observedAt;
        entry.findings = report.findings.slice(0, 512).map(f => ({ operation: f.operation, file: inventoryPath(f.file), line: f.line, ...inventoryRequest(f) }));
        if (report.findings.length > 512) entry.issues!.push("evidence-truncated");
        entry.reportId = prior?.web?.reportId ?? report.id;
        if (command === "approve") {
          if (!captured.digest) throw new Error("Approval requires a complete integrity manifest.");
          if (!values.confirm) {
            output(exportJson(report));
            process.stderr.write("Review the evidence. To approve these bytes, repeat with --confirm --digest " + captured.digest + "\n");
            return 0;
          }
          if (values.digest !== captured.digest) throw new Error("Review the current report and confirm its exact digest.");
          const record: LocalApproval = { id, directory: skill.path, digest: captured.digest, approvedAt: observedAt, reportId: report.id,
            source: entry.source ?? null, relativeDirectory: git?.directory ?? entry.directory ?? null, revision: git?.revision ?? null, policyVersion: policy?.version ?? null,
            ...(policy && {policy}), engine: report.engine!, ruleset: report.ruleset!,
            files: captured.files.map(({ path, digest }) => ({ path, digest })) };
          const fromReport = values["from-report"];
          if (fromReport) {
            const attested = approvedWebRecord(await fetchReviewedApproval(fromReport, captured.digest), captured.digest, fromReport);
            if ((record.source && record.source !== attested.source) || (record.relativeDirectory && record.relativeDirectory !== attested.relativeDirectory) || (record.revision && record.revision !== attested.revision)) {
              throw new Error("Reviewed source or directory does not match the local source metadata.");
            }
            Object.assign(record, attested);
          }
          if (captureSkill(skill.path).digest !== captured.digest) throw new Error("Content changed before approval could be saved.");
          state.approve(record, captured);
          output(JSON.stringify({ approved: true, id, digest: record.digest, reportId: record.reportId, approvedAt: record.approvedAt }, null, 2));
          return 0;
        }
      } catch (error) {
        if (mutation) throw error;
        entry.coverage = "failed"; entry.issues!.push("analysis-failed");
      }
      inventory.skills.push(entry);
    }
    const observed = new Set(inventory.skills.map(skill => skill.id));
    for (const prior of state.approvals()) {
      if (observed.has(prior.id) || !discovery.bases.some(base => within(base, prior.directory))) continue;
      if (inventory.skills.length >= 256) { inventory.issues!.push("limit"); break; }
      let missing = false;
      try { missing = !lstatSync(join(prior.directory, "SKILL.md"), { throwIfNoEntry: false }); } catch { /* Inaccessible entries stay unverified. */ }
      inventory.skills.push({ id: prior.id, name: inventoryPath(basename(prior.directory)), agents: ["Local"], scope: "explicit", digest: null,
        reportId: prior.web?.reportId, integrity: missing ? "missing" : "unverified", coverage: "unknown", observedAt, issues: [missing ? "missing-skill" : "unreadable"] });
    }
    inventory.skills.sort((a, b) => a.id.localeCompare(b.id));
    const validated = parseInventory(inventory);
    if (values.json || values.out || values.watch) output(JSON.stringify(validated, null, values.watch ? 0 : 2));
    else {
      const rows = validated.skills.map(item => [item.name, item.integrity, item.policyResult ?? "unknown", item.coverage, "unknown", item.digest ?? "-"].join("\t"));
      output(["Skill\tIntegrity\tPolicy\tCoverage\tUpstream\tSHA-256", ...rows,
        ...(validated.issues ?? []).map(issue => "Scan issue: " + issue)].join("\n"));
    }
    return exitStatus(command, validated);
  };
  try {
    let code = await runOnce();
    if (!values.watch) return code;
    // Poll the bounded manifest so an atomic directory replacement, rename or
    // disappearance does not detach the watcher from the selected location.
    const fingerprint = () => {
      const found = discover(configured);
      return JSON.stringify([found.issues, found.skills.map(skill => {
        const entry = captureSkill(skill.path);
        return [state.id(skill.path), entry.digest, entry.issues, state.approval(state.id(skill.path))?.approvedAt];
      })]);
    };
    let previous = fingerprint();
    let candidate = previous;
    let checking = false;
    await new Promise<void>((done, reject) => {
      let stopped = false;
      const timer = setInterval(async () => {
        if (checking || stopped) return;
        checking = true;
        try {
          const current = fingerprint();
          if (current !== previous && current === candidate) {
            code = await runOnce();
            previous = current;
          }
          candidate = current;
        } catch (error) { cleanup(); reject(error); }
        finally {
          checking = false;
          if (stopped) done();
        }
      }, 500);
      function cleanup() {
        stopped = true;
        clearInterval(timer);
        process.off("SIGINT", stop); process.off("SIGTERM", stop);
      }
      function stop() {
        cleanup();
        if (!checking) done();
      }
      process.once("SIGINT", stop); process.once("SIGTERM", stop);
    });
    return code;
  } finally { state.database.close(); }
}
