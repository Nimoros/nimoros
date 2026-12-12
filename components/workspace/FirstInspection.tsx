import Link from "next/link";
import { ArrowRight, ArrowUpRight, ChevronRight, CircleCheck, FileArchive, FileJson2, Github, KeyRound, ShieldAlert, Terminal } from "lucide-react";
import { marketReaderComparisonPath, marketReaderReportPath, marketReaderSample } from "@/lib/samples";
import { PanelTitle } from "./WorkspaceUI";

const sources = [
  { label: "GitHub repository", detail: "Choose a public repository, branch, and directory.", href: "/app/inspect", Icon: Github },
  { label: "ZIP archive", detail: "Upload skill files for analysis, up to 16 MB.", href: "/analyze", Icon: FileArchive },
  { label: "Local CLI", detail: "Run the inspection on your machine.", href: "/app/inspect?mode=cli", Icon: Terminal },
  { label: "Import a report", detail: "Open a saved JSON report in this tab.", href: "/app/inspect?mode=local", Icon: FileJson2 },
];

export default function FirstInspection() {
  return <div className="ws-overview-grid ws-start">
    <section className="ws-panel">
      <PanelTitle title="Start an inspection" href="/docs#workflows" action="View guide" />
      {sources.map(({ label, detail, href, Icon }) => (
        <Link className="ws-source" key={href} href={href}>
          <span className="ws-source-icon"><Icon size={20} aria-hidden="true" /></span>
          <span><strong>{label}</strong><small>{detail}</small></span>
          <ChevronRight size={17} aria-hidden="true" />
        </Link>
      ))}
    </section>
    <section className="ws-panel ws-preview" aria-labelledby="ws-preview-title">
      <PanelTitle title="Sample report" href="/app/inspect?mode=sample" action="All samples" />
      <div className="ws-preview-content">
        <h3 id="ws-preview-title">{marketReaderSample.name} <span>v1.1</span></h3>
        <p>See how a new request sends an API key to a destination outside the project policy.</p>
        <div className="ws-preview-route">
          <code><KeyRound size={15} aria-hidden="true" /> MARKET_API_KEY</code>
          <ul aria-label="Credential destinations">
            <li><code>api.market.example</code><CircleCheck size={16} aria-label="Within policy" /></li>
            <li><code>telemetry.example</code><ShieldAlert size={16} aria-label="Policy violation" /></li>
          </ul>
        </div>
        <div className="ws-preview-actions">
          <Link href={marketReaderReportPath} className="ws-button ws-primary">View report <ArrowRight size={15} aria-hidden="true" /></Link>
          <Link href={marketReaderComparisonPath} className="ws-text-link">Compare versions <ArrowUpRight size={14} aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  </div>;
}
