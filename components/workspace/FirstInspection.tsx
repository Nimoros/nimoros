import Link from "next/link";
import { ChevronRight, FileArchive, FileJson2, Github, Terminal } from "lucide-react";
import { PanelTitle } from "./WorkspaceUI";

const sources = [
  { label: "GitHub repository", detail: "Choose a public repository, branch, and directory.", href: "/app/inspect", Icon: Github },
  { label: "ZIP archive", detail: "Upload skill files for analysis, up to 16 MB.", href: "/analyze", Icon: FileArchive },
  { label: "Local CLI", detail: "Run the inspection on your machine.", href: "/app/inspect?mode=cli", Icon: Terminal },
  { label: "Import a report", detail: "Open a saved JSON report in this tab.", href: "/app/inspect?mode=local", Icon: FileJson2 },
];

export default function FirstInspection() {
  return <section className="ws-panel ws-start" id="start-inspection">
    <PanelTitle title="Start an inspection" href="/docs#workflows" action="View guide" />
    <div className="ws-sources">
      {sources.map(({ label, detail, href, Icon }) => (
        <Link className="ws-source" key={href} href={href}>
          <span className="ws-source-icon"><Icon size={20} aria-hidden="true" /></span>
          <span><strong>{label}</strong><small>{detail}</small></span>
          <ChevronRight size={17} aria-hidden="true" />
        </Link>
      ))}
    </div>
  </section>;
}
