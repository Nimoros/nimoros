import Form from "next/form";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowRight, ChevronDown, Files, Search, SlidersHorizontal } from "lucide-react";
import { ResultCard } from "@/components/explorer/public-ui";
import { RetrySnapshotSearch } from "@/components/explorer/RetrySnapshotSearch";
import { SkillDirectory } from "@/components/explorer/SkillDirectory";
import { explorerFilterKeys, type ExplorerFilters, type ExplorerResults } from "@/lib/explorer";
import { operationLabels } from "@/lib/model";
import { getExplorerStore } from "@/lib/server/explorer-store";
import { WorkspaceError } from "@/lib/server/http";
import { publicMetadata } from "@/lib/server/site-metadata";

export const metadata = publicMetadata("/explore", "Public skill explorer",
  "Browse skills from GitHub, inspect their source, and compare published findings by commit.");

type Params = Promise<Record<string, string | string[] | undefined>>;
type ExplorerQuery = { filters: ExplorerFilters; skill: string };

function snapshotUrl(filters: ExplorerFilters, skill: string) {
  const query = new URLSearchParams(filters);
  if (skill) query.set("skill", skill);
  const search = query.toString();
  return `/explore${search ? "?" + search : ""}#published-snapshots`;
}

function Hero({ skill, filters }: ExplorerQuery) {
  return <header className="xp-hero">
    <h1>Skill <em>explorer</em></h1>
    <p>Discover public skills, compare installs, and rate the ones you use.</p>
    <Form className="xp-search" action="/explore" scroll={false} role="search" aria-label="Skill directory" key={skill}>
      {Object.entries(filters).map(([name, value]) => <input key={name} type="hidden" name={name} value={value}/>)}
      <Search size={20} aria-hidden="true"/>
      <input type="search" name="skill" aria-label="Search skills by name, author, or description" placeholder="Search skills" maxLength={150} defaultValue={skill}/>
      <button type="submit">Search</button>
    </Form>
  </header>;
}

function SnapshotFilters({ filters, skill, active }: ExplorerQuery & { active: boolean }) {
  return <details className="xp-filter-panel" open={active} key={snapshotUrl(filters, skill)}>
    <summary><SlidersHorizontal size={16} aria-hidden="true"/>Search and filter <ChevronDown size={15} aria-hidden="true"/></summary>
    <Form className="xp-filters" action="/explore#published-snapshots" aria-label="Search and filter public snapshots">
      {skill && <input type="hidden" name="skill" value={skill} />}
      <label>Search<input name="q" type="search" maxLength={150} defaultValue={filters.q} placeholder="Repository, directory, or commit"/></label>
      <label>Repository<input name="repository" maxLength={150} defaultValue={filters.repository} placeholder="owner/repository"/></label>
      <label>Permission<select name="permission" defaultValue={filters.permission || ""}><option value="">All permissions</option>
        {Object.entries(operationLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>Credential category<select name="credential" defaultValue={filters.credential || ""}><option value="">All categories</option>
        {["API key", "Token", "Password", "Wallet credential", "Other credential"].map(category => <option key={category}>{category}</option>)}</select></label>
      <label>External domain<input name="domain" maxLength={200} defaultValue={filters.domain} placeholder="Domain name"/></label>
      <label>Highest severity<select name="severity" defaultValue={filters.severity || ""}><option value="">All severities</option>
        {["info","low","medium","high"].map(s=><option value={s} key={s}>{s}</option>)}</select></label>
      <label>Scanned since<input type="date" name="since" defaultValue={filters.since}/></label>
      <label>Coverage<select name="coverage" defaultValue={filters.coverage || ""}><option value="">All coverage</option>
        <option value="evaluated">Evaluated scope</option><option value="partial">Partial</option></select></label>
      <div className="xp-actions"><button type="submit" className="xp-primary">Apply filters</button>
        {active && <Link prefetch={false} href={snapshotUrl({}, skill)}>Clear filters</Link>}</div>
    </Form>
  </details>;
}

async function Catalog({ skill, filters }: ExplorerQuery) {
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

  return <section id="published-snapshots" className="xp-catalog" aria-labelledby="snapshot-heading">
    <h2 id="snapshot-heading">Published snapshots {results && <span className="xp-count">{results.total}</span>}</h2>
    <SnapshotFilters filters={filters} skill={skill} active={active}/>
    {inputError ? <p className="xp-note" role="alert">{inputError}</p> : !results ? <div className="xp-empty">
      <p role="status">Published inspections are temporarily unavailable.</p>
      <RetrySnapshotSearch/>
    </div> : <>
      {results.snapshots.map(snapshot => <ResultCard key={snapshot.id} snapshot={snapshot}/>)}
      {results.total === 0 && (active ? <p className="xp-empty">No published snapshots match these filters. <Link href={snapshotUrl({}, skill)} prefetch={false}>Show all snapshots</Link></p> : <div className="xp-empty">
        <span className="xp-icon"><Files size={22} aria-hidden="true"/></span>
        <div>
          <h3>No snapshots have been published yet</h3>
          <p>To share a GitHub inspection, review its public preview in your workspace and confirm publication.</p>
        </div>
        <Link href="/app/reports" className="xp-reports" prefetch={false}>Open reports <ArrowRight size={16} aria-hidden="true"/></Link>
      </div>)}
      {lastPage > 1 && <nav className="xp-actions" aria-label="Catalog pages">
        {results.page > 1 && <Link href={pageUrl(results.page - 1)} prefetch={false}>Previous</Link>}
        <span>Page {results.page} of {lastPage}</span>
        {results.page < lastPage && <Link href={pageUrl(results.page + 1)} prefetch={false}>Next</Link>}
      </nav>}
    </>}
  </section>;
}

async function Explorer({ searchParams }: { searchParams: Params }) {
  await connection();
  const raw = await searchParams;
  const first = (key: string) => {
    const value = raw[key];
    return (Array.isArray(value) ? value[0] : value)?.trim();
  };
  const skill = first("skill")?.slice(0, 150) || "";
  const filters: ExplorerFilters = {};
  for (const key of explorerFilterKeys) {
    const value = first(key);
    if (value) filters[key] = value;
  }

  return <>
    <Hero skill={skill} filters={filters}/>
    <Suspense fallback={<p className="xp-loading" role="status">Loading global skills…</p>}>
      <SkillDirectory skill={skill} filters={filters}/>
    </Suspense>
    <Suspense fallback={<p className="xp-loading" role="status">Loading public snapshots…</p>}>
      <Catalog skill={skill} filters={filters}/>
    </Suspense>
  </>;
}

export default function ExplorePage({ searchParams }: { searchParams: Params }) {
  return <Suspense fallback={<Hero skill="" filters={{}}/>}><Explorer searchParams={searchParams}/></Suspense>;
}
