import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { operationLabels } from "@/lib/model";
import { getExplorerStore } from "@/lib/server/explorer-store";
import { ResultCard } from "@/components/explorer/public-ui";

type Params = Promise<Record<string, string | string[] | undefined>>;
const keys = ["q","repository","permission","credential","domain","severity","since","coverage","page"] as const;

async function Catalog({ searchParams }: { searchParams: Params }) {
  await connection();
  const raw = await searchParams;
  const filters: Partial<Record<typeof keys[number], string>> = {};
  for (const k of keys) if (typeof raw[k] === "string" && raw[k]) filters[k] = raw[k].slice(0,300);
  const {snapshots,total,page,pageSize} = await getExplorerStore().search(filters);
  function nav(target:number) {
    const next = new URLSearchParams(filters);
    next.set("page",String(target));
    return "/explore?" + next;
  }
  if (total && page > Math.ceil(total/pageSize)) redirect(nav(Math.ceil(total/pageSize)));
  return <><form className="xp-filters" action="/explore" method="get" aria-label="Search and filter public snapshots">
    <label>Search<input name="q" type="search" maxLength={150} defaultValue={filters.q}/></label>
    <label>Repository<input name="repository" maxLength={150} defaultValue={filters.repository} placeholder="owner/repository"/></label>
    <label>Permission<select name="permission" defaultValue={filters.permission || ""}><option value="">All permissions</option>
      {Object.entries(operationLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label>Credential category<select name="credential" defaultValue={filters.credential || ""}><option value="">All categories</option>
      {["API key", "Token", "Password", "Wallet credential", "Other credential"].map(category => <option key={category}>{category}</option>)}</select></label>
    <label>External domain<input name="domain" maxLength={200} defaultValue={filters.domain} placeholder="api.example.com"/></label>
    <label>Highest severity<select name="severity" defaultValue={filters.severity || ""}><option value="">All severities</option>
      {["info","low","medium","high"].map(s=><option value={s} key={s}>{s}</option>)}</select></label>
    <label>Scanned since<input type="date" name="since" defaultValue={filters.since}/></label>
    <label>Coverage<select name="coverage" defaultValue={filters.coverage || ""}><option value="">All coverage</option>
      <option value="evaluated">Evaluated scope</option><option value="partial">Partial</option></select></label>
    <div className="xp-actions"><button type="submit" className="xp-primary">Apply filters</button>
      {Object.keys(filters).length > 0 && <Link prefetch={false} href="/explore">Clear filters</Link>}</div>
  </form>
  <section className="xp-section"><h2>Published snapshots <span className="xp-count">{total}</span></h2>
    {snapshots.map(snapshot=><ResultCard key={snapshot.id} snapshot={snapshot}/>)}
    {!snapshots.length && <p>{Object.keys(filters).length ? "No published snapshots match these filters." : "No snapshots have been published."}</p>}
    {total > pageSize && <nav className="xp-actions" aria-label="Catalog pages">
      {page>1 && <Link href={nav(page-1)} prefetch={false}>Previous</Link>}
      <span>Page {page} of {Math.ceil(total/pageSize)}</span>
      {page*pageSize < total && <Link href={nav(page+1)} prefetch={false}>Next</Link>}
    </nav>}
  </section></>;
}

export default function ExplorePage({searchParams}:{searchParams:Params}) {
  return <><header className="xp-heading"><h1>Public skill explorer</h1>
    <p>Search published inspections of public repositories. Each snapshot records the commit and the scope of its static checks.</p></header>
    <Suspense fallback={<p role="status">Loading public snapshots…</p>}><Catalog searchParams={searchParams}/></Suspense></>;
}
