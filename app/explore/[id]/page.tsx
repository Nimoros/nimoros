import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getExplorerStore } from "@/lib/server/explorer-store";
import { siteOrigin } from "@/lib/server/site-origin.mjs";
import { operationLabels } from "@/lib/model";
import { ShareSnapshot } from "@/components/explorer/ShareSnapshot";
import { EvidenceList, publicPath, repoName, scanDate, SnapshotMeta } from "@/components/explorer/public-ui";

export const metadata = { title: "Public inspection snapshot" };

async function Snapshot({params}:{params:Promise<{id:string}>}) {
  await connection();
  const {id} = await params;
  const detail = /^pub-[a-f0-9]{32}$/.test(id) ? await getExplorerStore().detail(id) : null;
  if (!detail) notFound();
  const {snapshot,timeline} = detail;
  const latest = timeline.find(item=>item.id !== snapshot.id && item.scannedAt > snapshot.scannedAt);
  // A server component below connection() evaluates freshness for this request.
  // eslint-disable-next-line react-hooks/purity
  const old = Date.now() - Date.parse(snapshot.scannedAt) > 30 * 86400_000;
  return <><Link href="/explore" className="xp-back" prefetch={false}>← Public explorer</Link>
    <header className="xp-heading"><h1>{repoName(snapshot.repository)}</h1>
      <p>Public inspection · {snapshot.directory || "Repository root"}</p><SnapshotMeta snapshot={snapshot}/>
      {(latest || old) && <p className="xp-note">{latest ? <>A more recent published inspection is available. <Link href={publicPath(latest.id)} prefetch={false}>Open newer snapshot</Link></>
        : "This scan is over 30 days old. Its findings apply to the recorded commit."}</p>}
    </header>
    <section className="xp-section"><h2>Inspection scope</h2>
      <dl className="xp-facts">
        <div><dt>Public source</dt><dd><a href={snapshot.repository}>{repoName(snapshot.repository)}</a></dd></div>
        <div><dt>Analyzed files</dt><dd>{snapshot.analyzedFiles}</dd></div>
        <div><dt>Analyzer / ruleset</dt><dd>{snapshot.engine} · {snapshot.ruleset}</dd></div>
        <div><dt>Publication ruleset</dt><dd>{snapshot.publicRuleset}</dd></div>
        <div><dt>Publication date</dt><dd><time dateTime={snapshot.publishedAt}>{scanDate(snapshot.publishedAt)}</time></dd></div>
        <div><dt>Observed permissions</dt><dd>{snapshot.permissions.map(p=>operationLabels[p]).join(", ") || "None recorded"}</dd></div>
        <div><dt>Credential categories</dt><dd>{snapshot.credentialCategories.join(", ") || "None published"}</dd></div>
        <div><dt>External domains</dt><dd>{snapshot.domains.join(", ") || "None published"}</dd></div>
      </dl>
      <h3>Limitations</h3><p>Static evidence describes source patterns in this commit. Runtime behavior and the state of installed copies are unknown.</p>
      {!!snapshot.limitations.length && <ul>{snapshot.limitations.map(item=><li key={item}>{item}</li>)}</ul>}
    </section>
    <EvidenceList snapshot={snapshot}/>
    <section className="xp-section"><h2>Version timeline</h2><ol className="xp-timeline">{timeline.map(item=>
      <li key={item.id}><time dateTime={item.scannedAt}>{scanDate(item.scannedAt)}</time>
        {item.id === id ? <strong aria-current="page"><code>{item.commit.slice(0,12)}</code> · current snapshot</strong>
          : <><Link prefetch={false} href={publicPath(item.id)}><code>{item.commit.slice(0,12)}</code></Link>
            <Link prefetch={false} href={publicPath(id)+"/compare/"+encodeURIComponent(item.id)}>Compare with this snapshot</Link></>}
      </li>)}</ol></section>
    <ShareSnapshot id={id} site={siteOrigin()}/>
  </>;
}

export default function PublicSnapshotPage({params}:{params:Promise<{id:string}>}) {
  return <Suspense fallback={<p role="status">Loading public inspection…</p>}><Snapshot params={params}/></Suspense>;
}
