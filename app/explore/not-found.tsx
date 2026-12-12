import Link from "next/link";
export default function ExplorerNotFound() {
  return <section className="xp-section"><h1>Public snapshot unavailable</h1>
    <p>The snapshot may have been withdrawn, or the address may be incorrect.</p><Link href="/explore">Browse public snapshots</Link></section>;
}
