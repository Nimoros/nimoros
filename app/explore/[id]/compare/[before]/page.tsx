import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { getExplorerStore } from "@/lib/server/explorer-store";
import { operationLabels } from "@/lib/model";
import { publicPath, repoName, SnapshotMeta } from "@/components/explorer/public-ui";

export const metadata = { title: "Compare public snapshots" };
type Params = Promise<{id:string; before:string}>;
function difference(current: string[], previous: string[]) {
  const other = new Set(previous);
  return [...new Set(current)].filter(item=>!other.has(item)).sort();
}
async function Comparison({params}:{params:Params}) {
  await connection();
  const {id,before:baseline} = await params;
  const valid = (v:string) => /^pub-[0-9a-f]{32}$/.test(v);
  if (!valid(id) || !valid(baseline) || id === baseline) notFound();
  const pair = await getExplorerStore().compare(baseline,id);
  if (!pair) notFound();
  const {before,after} = pair;
  const dimensions: [string,string[],string[]][] = [
    ["Observed permissions",before.permissions.map(p=>operationLabels[p]),after.permissions.map(p=>operationLabels[p])],
    ["Credential categories",before.credentialCategories,after.credentialCategories],
    ["External domains",before.domains,after.domains],
    ["Coverage limitations",before.limitations,after.limitations],
  ];
  const evidenceKey = (row:typeof after.evidence[number]) => JSON.stringify([row.operation,row.credentialCategory,row.domain,row.file,row.severity]);
  const priorEvidence = new Map<string,number>();
  for (const row of before.evidence) {
    const key=evidenceKey(row);
    priorEvidence.set(key,(priorEvidence.get(key)||0)+1);
  }
  const addedEvidence = after.evidence.filter(row=>{
    const key=evidenceKey(row), count=priorEvidence.get(key)||0;
    if (!count) return true;
    priorEvidence.set(key,count-1);
    return false;
  });
  return <><Link prefetch={false} className="xp-back" href={publicPath(id)}>← Public inspection</Link>
    <header className="xp-heading"><h1>Compare public snapshots</h1><p>{repoName(after.repository)} · {after.directory || "Repository root"}</p></header>
    <div className="xp-comparison">{[before,after].map((s,i)=><section className="xp-section" key={s.id}><h2>{i ? "Compared snapshot" : "Reference snapshot"}</h2>
      <SnapshotMeta snapshot={s}/><Link href={publicPath(s.id)} prefetch={false}>Open snapshot</Link></section>)}</div>
    <section className="xp-section"><h2>Access changes</h2>
      {(before.coverage === "partial" || after.coverage === "partial") && <p>Coverage is partial in this comparison. A missing observation may fall outside the checks performed.</p>}
      {dimensions.map(([label,prev,next])=>{
        const added=difference(next,prev), removed=difference(prev,next);
        return <div key={label} className="xp-delta"><h3>{label}</h3>
          {added.length>0 && <p>Added · {added.join(", ")}</p>}
          {removed.length>0 && <p>No longer observed · {removed.join(", ")}</p>}
          {!added.length && !removed.length && <p>No published changes.</p>}
        </div>;
      })}
    </section>
    <section className="xp-section"><h2>New evidence</h2>
      <p>{addedEvidence.length} newly observed items in this public projection.</p>
      {!!addedEvidence.length && <ul className="xp-timeline">{addedEvidence.map(row=><li key={row.id}>
        <Link href={publicPath(id)+"#"+encodeURIComponent(row.id)} prefetch={false}>{operationLabels[row.operation]} · {row.file && row.line ? row.file+":"+row.line : row.id}</Link>
      </li>)}</ul>}
    </section></>;
}

export default function ComparePublicPage({params}:{params:Params}) {
  return <Suspense fallback={<p role="status">Loading public comparison…</p>}><Comparison params={params}/></Suspense>;
}
