import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ResultCard } from "@/components/explorer/public-ui";
import { RetrySnapshotSearch } from "@/components/explorer/RetrySnapshotSearch";
import { SkillDirectory } from "@/components/explorer/SkillDirectory";
import { explorerFilterKeys, type ExplorerFilters, type ExplorerResults } from "@/lib/explorer";
import { operationLabels } from "@/lib/model";
import { getExplorerStore } from "@/lib/server/explorer-store";
import { WorkspaceError } from "@/lib/server/http";

type Params = Promise<Record<string, string | string[] | undefined>>;

function snapshotUrl(filters: ExplorerFilters, skill: string) {
  const query = new URLSearchParams({ ...filters });
  if (skill) query.set("skill", skill);
  const search = query.toString();
  return `/explore${search ? "?" + search : ""}#published-snapshots`;
}

function SnapshotFilters({ filters, skill, active }: { filters: ExplorerFilters; skill: string; active: boolean }) {
  return <details open={active}>
    <summary>Search and filter snapshots</summary>
    <form className="xp-filters" action="/explore#published-snapshots" method="get" aria-label="Search and filter public snapshots">
      {skill && <input type="hidden" name="skill" value={skill} />}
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
        {active && <Link prefetch={false} href={snapshotUrl({}, skill)}>Clear filters</Link>}</div>
    </form>
  </details>;
}

async function Catalog({ searchParams }: { searchParams: Params }) {
  await connection();
  const raw = await searchParams;
  const filters: ExplorerFilters = {};
  for (const key of explorerFilterKeys) {
    const value = raw[key];
    const first = Array.isArray(value) ? value[0] : value;
    if (first?.trim()) filters[key] = first.trim();
  }
  const skill = (Array.isArray(raw.skill) ? raw.skill[0] : raw.skill)?.trim().slice(0, 150) || "";
  const active = Object.keys(filters).some(key => key !== "page");
  let results: ExplorerResults | undefined;
  let inputError: string | undefined;
  try {
    results = await getExplorerStore().search(filters);
  } catch (error) {
    if (error instanceof WorkspaceError && error.status === 400) inputError = error.message;
    else console.error("Public snapshot search failed", error instanceof Error ? error.name : "Unknown error");
  }

  function pageUrl(page: number) {
    const next = { ...filters };
    if (page > 1) next.page = String(page);
    else delete next.page;
    return snapshotUrl(next, skill);
  }
  const lastPage = results ? Math.max(1, Math.ceil(results.total / results.pageSize)) : 1;
  if (results && results.page > lastPage) redirect(pageUrl(lastPage));

  return <section id="published-snapshots" className="xp-section" aria-labelledby="snapshot-heading">
    <h2 id="snapshot-heading">Published snapshots {results && <span className="xp-count">{results.total}</span>}</h2>
    <SnapshotFilters filters={filters} skill={skill} active={active}/>
    {inputError ? <p role="alert">{inputError}</p> : !results ? <div>
      <p role="status">Published inspections are temporarily unavailable.</p>
      <RetrySnapshotSearch/>
    </div> : <>
      {results.snapshots.map(snapshot => <ResultCard key={snapshot.id} snapshot={snapshot}/>)}
      {results.total === 0 && (active ? <p>No published snapshots match these filters. <Link href={snapshotUrl({}, skill)} prefetch={false}>Show all snapshots</Link></p> : <div>
        <p>No snapshots have been published yet. To share a public inspection, open its report, review the public preview, and confirm publication.</p>
        <div className="xp-actions"><Link href="/analyze">Analyze a skill</Link><Link href="/app/reports">Open workspace reports</Link></div>
      </div>)}
      {lastPage > 1 && <nav className="xp-actions" aria-label="Catalog pages">
        {results.page > 1 && <Link href={pageUrl(results.page - 1)} prefetch={false}>Previous</Link>}
        <span>Page {results.page} of {lastPage}</span>
        {results.page < lastPage && <Link href={pageUrl(results.page + 1)} prefetch={false}>Next</Link>}
      </nav>}
    </>}
  </section>;
}

export default function ExplorePage({ searchParams }: { searchParams: Params }) {
  return <><header className="xp-heading"><h1>Public skill explorer</h1>
    <p>Browse public skills and review published inspections for a specific commit.</p></header>
    <Suspense fallback={<p role="status">Loading skills…</p>}><SkillDirectory searchParams={searchParams}/></Suspense>
    <Suspense fallback={<p role="status">Loading public snapshots…</p>}><Catalog searchParams={searchParams}/></Suspense></>;
}
