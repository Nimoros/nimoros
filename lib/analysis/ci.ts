import { appendFileSync, lstatSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import { ciSarif, evaluateCi, failedCi, type CiResult, type CiThresholds } from "../ci";
import { readBoundedFile } from "../installed/manifest";
import { parsePolicy } from "../validation";
import { analyzeInWorker } from "../server/worker";
import type { Policy, Report } from "../model";
import { readLocalSource } from "./local";
import { inspectionReport } from "./report";
import { safeSourcePath, type SourceFiles } from "./source";

export const ciHelp = "npm run nimoros -- ci <candidate-root> --base <trusted-base-root> [--config .nimoros/ci.json] [--sarif <new-file>] [--head-sha <commit>] [--github-actions]";
interface Config extends CiThresholds { policy: string; scope: string }

function configObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function parseCiConfig(data: unknown): Config {
  if (!configObject(data) || Object.keys(data).some(k => !["scope", "policy", "failOnReview", "failOnPartial"].includes(k))) throw new Error("Invalid trusted CI configuration.");
  const relative = (value: unknown): value is string => typeof value === "string" && safeSourcePath(value) && !/^[A-Za-z]:/.test(value);
  if (data.scope !== undefined && data.scope !== "" && !relative(data.scope) || data.policy !== undefined && !relative(data.policy)
    || ["failOnReview", "failOnPartial"].some(k => data[k] !== undefined && typeof data[k] !== "boolean")) throw new Error("Invalid trusted CI configuration.");
  return { scope: data.scope as string || "", policy: data.policy as string || ".nimoros/policy.json",
    failOnReview: data.failOnReview !== false, failOnPartial: data.failOnPartial !== false };
}

function contained(root: string, path: string, allowMissing = false) {
  if (path && (!safeSourcePath(path) || /^[a-z]:/i.test(path))) throw new Error("Invalid path in trusted configuration.");
  let file = root;
  for (const part of path.split("/").filter(Boolean)) {
    file = join(file, part);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat && allowMissing) return undefined;
    if (!stat || stat.isSymbolicLink() || realpathSync(file) !== file) throw new Error("Unavailable or linked inspection path.");
  }
  return file;
}

function textFiles(data: SourceFiles) {
  const map = new Map<string,string>((data.files || []).map(f => [f.path,f.text]));
  for (const file of data.documents || []) map.set(file.path,file.text);
  if (data.skill !== undefined) map.set("SKILL.md",data.skill);
  return map;
}

// Bounded LCS compares inspected text only. Large ambiguous interiors receive
// annotations only on lines absent from the base; the full scan still contributes to the verdict.
export function changedSourceLines(before: SourceFiles | undefined, after: SourceFiles, scope: string) {
  const previous = before ? textFiles(before) : new Map<string,string>();
  const current = textFiles(after);
  const changed: Record<string,number[]> = Object.create(null);
  let budget = 6_000_000;
  for (const [file, text] of current) {
    const oldText = previous.get(file);
    if (oldText === text) continue;
    const lines = text.split(/\r?\n/);
    const key = scope ? scope + "/" + file : file;
    if (oldText === undefined) { changed[key] = Array.from({length:Math.min(lines.length,20000)}, (_,i) => i+1); continue; }
    const prior = oldText.split(/\r?\n/);
    let start = 0, left = prior.length, right = lines.length;
    while (start < left && start < right && prior[start] === lines[start]) start++;
    while (left > start && right > start && prior[left-1] === lines[right-1]) { left--; right--; }
    const n = left - start, m = right - start;
    const inserted: number[] = [];
    if ((n+1)*(m+1) > Math.min(400_000,budget)) {
      const seen = new Set(prior.slice(start,left));
      for (let j=start;j<right && inserted.length<20000;j++) if (!seen.has(lines[j])) inserted.push(j+1);
    } else {
      const w = m+1, table = new Uint32Array((n+1)*w);
      budget -= table.length;
      for (let i=n-1;i>=0;i--) for (let j=m-1;j>=0;j--) {
        table[i*w+j] = prior[start+i] === lines[start+j] ? 1+table[(i+1)*w+j+1] : Math.max(table[(i+1)*w+j],table[i*w+j+1]);
      }
      let i=0, j=0;
      while (j<m && inserted.length<20000) {
        if (i<n && prior[start+i] === lines[start+j]) { i++; j++; }
        else if (i<n && table[(i+1)*w+j] >= table[i*w+j+1]) i++;
        else { inserted.push(start+j+1); j++; }
      }
    }
    changed[key]=inserted;
  }
  return changed;
}

function emitActions(result: CiResult, sha?: string) {
  const escape = (value: string) => value.replaceAll("%","%25").replaceAll("\r","%0D").replaceAll("\n","%0A");
  for (const item of result.annotations) {
    const path = escape(item.path).replaceAll(",","%2C").replaceAll(":","%3A");
    const level = item.annotation_level === "failure" ? "error" : "warning";
    process.stdout.write("::"+level+" file="+path+",line="+item.start_line+"::"+escape(item.message)+"\n");
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    "### NIMOROS inspection\n\n"+result.outcome+" · "+result.summary+(sha?"\n\nHead commit `"+sha+"`":"")+"\n");
}

export async function runCi(args: string[], workerEntry: URL) {
  const { positionals, values }=parseArgs({args,allowPositionals:true,options:{
    base:{type:"string"},config:{type:"string"},sarif:{type:"string"},"head-sha":{type:"string"},
    "github-actions":{type:"boolean"},help:{type:"boolean",short:"h"},
  }});
  if (values.help) { process.stdout.write(ciHelp+"\n"); return 0; }
  let result: CiResult = failedCi(), report: Report | undefined;
  const sha = values["head-sha"];
  try {
    if (!values.base || positionals.length!==1 || sha && !/^[a-f0-9]{40}$/.test(sha)) throw new Error("Invalid inspection inputs.");
    const root = (arg: string) => {
      const file=resolve(arg);
      if (!lstatSync(file).isDirectory()) throw new Error("Choose two local source directories.");
      return realpathSync(file);
    };
    const base=root(values.base), candidate=root(positionals[0]);
    const configPath=contained(base,values.config || ".nimoros/ci.json",!values.config);
    const config=parseCiConfig(configPath ? JSON.parse(readBoundedFile(configPath,16*1024).toString("utf8")) : {});
    const policy=parsePolicy(readBoundedFile(contained(base,config.policy)!,512*1024).toString("utf8"));
    const oldPath=contained(base,config.scope,true);
    const old=oldPath ? readLocalSource(oldPath) : undefined;
    const current=readLocalSource(contained(candidate,config.scope)!);
    async function inspect(data: SourceFiles, role: string, policy: Policy) {
      const scan=await analyzeInWorker(data,new AbortController().signal, opts=>new Worker(workerEntry,opts));
      return inspectionReport({id:"ci-"+role,projectId:"ci",name:"Pull request inspection",source:"ci",scope:config.scope,
        version:role,provenance:"local",...(role==="head" && sha && {revision:sha})},scan,policy);
    }
    const earlier=old ? await inspect(old,"base",policy) : undefined;
    report=await inspect(current,"head",policy);
    result=evaluateCi(report,earlier,config,changedSourceLines(old,current,config.scope));
  } catch { process.stderr.write("CI inspection failed. Check the base policy, configuration, source directories, and worker.\n"); }
  if (values.sarif) writeFileSync(values.sarif,JSON.stringify(ciSarif(report,result,sha),null,2)+"\n",{flag:"wx",mode:0o600});
  if (values["github-actions"]) emitActions(result,sha && /^[a-f0-9]{40}$/.test(sha) ? sha : undefined);
  process.stdout.write(JSON.stringify({headSha:sha && /^[a-f0-9]{40}$/.test(sha)?sha:null,...result},null,2)+"\n");
  return result.outcome==="technical-failure" ? 1 : result.outcome==="denied" ? 2 : result.conclusion==="failure" ? 3 : 0;
}
