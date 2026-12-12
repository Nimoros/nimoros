import Link from "next/link";
import { operationLabels } from "@/lib/model";
import type { PublicSnapshot } from "@/lib/explorer";

export const publicPath = (id: string) => "/explore/" + encodeURIComponent(id);
export function repoName(url: string) { return url.replace(/^https:\/\/github\.com\//,""); }
export function scanDate(value: string) {
  return new Intl.DateTimeFormat("en", {year:"numeric",month:"short",day:"numeric",timeZone:"UTC"}).format(new Date(value));
}

export function SnapshotMeta({snapshot}: {snapshot:PublicSnapshot}) {
  return <dl className="xp-facts">
    <div><dt>Commit</dt><dd><a href={snapshot.repository + "/commit/" + snapshot.commit}><code>{snapshot.commit.slice(0,12)}</code></a></dd></div>
    <div><dt>Scanned</dt><dd><time dateTime={snapshot.scannedAt}>{scanDate(snapshot.scannedAt)}</time></dd></div>
    <div><dt>Highest severity</dt><dd>{snapshot.severity}</dd></div>
    <div><dt>Coverage</dt><dd>{snapshot.coverage === "partial" ? "Partial" : "Evaluated scope"}</dd></div>
  </dl>;
}

export function ResultCard({snapshot}: {snapshot:PublicSnapshot}) {
  return <article className="xp-result"><div>
    <h3><Link href={publicPath(snapshot.id)} prefetch={false}>{repoName(snapshot.repository)}</Link></h3>
    <p>{snapshot.directory || "Repository root"}</p></div><SnapshotMeta snapshot={snapshot}/></article>;
}

export function EvidenceList({snapshot}: {snapshot:PublicSnapshot}) {
  return <section className="xp-section"><h2>Public evidence</h2>
    {!snapshot.evidence.length && <p>No publishable evidence locations for this snapshot.</p>}
    {snapshot.evidence.map(item => {
      const href = item.file && item.line ? snapshot.repository + "/blob/" + snapshot.commit + "/" + item.file.split("/").map(encodeURIComponent).join("/") + "#L" + item.line : null;
      return <details key={item.id} id={item.id} className="xp-evidence">
        <summary>{operationLabels[item.operation]} <span>{item.severity}</span></summary>
        <dl className="xp-facts">
          <div><dt>Evidence ID</dt><dd><code>{item.id}</code></dd></div>
          <div><dt>Credential category</dt><dd>{item.credentialCategory || "Unknown or unavailable"}</dd></div>
          <div><dt>External domain</dt><dd>{item.domain || "Unknown or unavailable"}</dd></div>
          <div><dt>Source location</dt><dd>{href ? <a href={href}>{item.file}:{item.line}</a> : "Withheld or unavailable"}</dd></div>
        </dl>
      </details>;
    })}
  </section>;
}
