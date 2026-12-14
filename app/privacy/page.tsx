import Link from "next/link";
import { marketingFontClassName } from "@/app/fonts/marketing";
import { BrandMark } from "@/components/BrandMark";
import { publicMetadata } from "@/lib/server/site-metadata";
import styles from "./privacy.module.css";

export const metadata = publicMetadata("/privacy", "Privacy and your data",
  "How NIMOROS processes inspections, reports and public snapshots.");

export default function PrivacyPage() {
  const support = process.env.NIMOROS_SUPPORT_EMAIL?.trim();
  return <main className={`${marketingFontClassName} ${styles.page}`} id="main-content">
    <nav aria-label="Privacy navigation"><Link href="/"><BrandMark/> NIMOROS</Link><Link href="/app/settings">Data controls →</Link></nav>
    <h1>Privacy and your data</h1>
    <p>What happens when you inspect a skill, save a report or share a snapshot.</p>
    <h2>Source files and reports</h2>
    <p>Our server downloads public GitHub archives or reads the ZIP you upload. It analyzes files as text without executing them. The scanner processes the archive in memory. It saves a report containing file names, selected redacted code excerpts, credential references, destinations, policy results and coverage. Redaction can miss sensitive text. Review the source before uploading.</p>
    <p>For sensitive work, use the <Link href="/docs#workflows">local CLI</Link>. A local inspection stays on your device unless you choose to share or save it online.</p>
    <h2>Workspace access</h2>
    <p>A guest workspace uses a browser cookie that lasts up to one year. Clearing that cookie can remove your access while saved records remain. When sign-in is available, you can link a workspace to a verified Supabase identity in <Link href="/app/settings">Settings</Link>. Signed-in sessions last up to 30 days. Returning users reopen their account workspace, keeping guest work separate. Team invitations give collaborators access to GitHub inspection evidence and reviews. Editors can record finding decisions.</p>
    <h2>Retention and deletion</h2>
    <p>Reports remain until deletion by default. Settings lets you schedule expiry or delete a saved report, its linked reviews, watches and public snapshot. Deleting the entire workspace also removes its projects, account link, sessions, ratings, bookmarks and integration settings. The external identity provider keeps its own account. Previously downloaded copies, third-party deliveries and existing backup copies may remain outside the active database.</p>
    <h2>Sharing and connected services</h2>
    <p>Explore publishes a separate sanitized snapshot after your preview and confirmation. The snapshot can remain public if the original repository becomes private. Withdraw it from the report. Skill ratings appear in aggregate. Reports of suspicious skills are visible to the service operator.</p>
    <p>GitHub receives requests for repository metadata and archives. Optional AI assistance shares selected evidence for ranking only on request. Enabled notifications send summaries to your chosen services. Local device inventory is synced only after pairing. Rate limits use short-lived counters and hashed identifiers.</p>
    <h2>Questions and removal requests</h2>
    <p>{support && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(support) ? <>Email <a href={"mailto:" + support}>{support}</a> for privacy, safety or takedown requests.</> :
      <>Use <Link href="/app/settings">workspace data controls</Link> for removal. For a public skill, use the reporting option in <Link href="/explore">Explore</Link>. Contact your deployment operator if you have lost access.</>} Never send passwords, private code or access tokens.</p>
  </main>;
}
