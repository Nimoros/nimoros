import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, FileCode2, SquareTerminal } from "lucide-react";
import { marketingFontClassName } from "@/app/fonts/marketing";
import { MarketingHeader } from "@/components/marketing/MarketingHeader";
import { Footer } from "@/components/marketing/Footer";
import { brand } from "@/lib/brand";
import { marketReaderComparisonPath } from "@/lib/samples";
import { DocsOutline } from "./DocsOutline";
import "./docs.css";

export const metadata: Metadata = { title: "Documentation" };
export const viewport: Viewport = { colorScheme: "light", themeColor: brand.ink };

const sections = [
  ["overview", "Overview"],
  ["workflows", "Repository and CLI quickstart"],
  ["review", "How review works"],
  ["reports", "Reading reports"],
  ["destinations", "Credential destinations"],
  ["policies", "Declarations and policies"],
  ["versions", "Version comparison"],
  ["scope", "Supported checks"],
  ["privacy", "Privacy and troubleshooting"],
] as const;

const commands = `npm install
npm run flowmead -- inspect ./skill --project "My skill" --out report.json
npm run flowmead -- compare before.json after.json --out changes.json
npm run flowmead -- check ./skill --policy ./policy.json`;

export default function Docs() {
  return (
    <div className={`doc-site ${marketingFontClassName}`}>
      <MarketingHeader />
      <main id="main-content" tabIndex={-1} className="doc-page">
        <header className="doc-mast">
          <div className="mk-container doc-mast-inner">
            <div>
              <h1>Documentation</h1>
              <p>A field guide to skill access, credential destinations, and project policy.</p>
              <div className="doc-mast-actions">
                <Link className="doc-button doc-console-link" href="/app/inspect">
                  Inspect a repository <ArrowUpRight size={16} aria-hidden="true" />
                </Link>
                <a className="doc-quickstart-link" href="#workflows">
                  Quickstart <ArrowDown size={15} aria-hidden="true" />
                </a>
              </div>
            </div>
            <Link className="doc-callout" href="/app/reports">
              <span className="doc-callout-icon"><FileCode2 size={20} aria-hidden="true" /></span>
              <span className="doc-file-text">
                <strong>Workspace reports</strong>
                <small>Open your saved inspections and imports</small>
              </span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </header>

        <div className="mk-container doc-layout">
          <DocsOutline sections={sections} />
          <article className="doc-article">
            <section id="overview" tabIndex={-1}>
              <h2>Overview</h2>
              <p>The {brand.name} workspace helps you review an AI skill before installation or an update. Start with the access it declares, trace the operations visible in its source, and decide whether those observations fit your project.</p>
            </section>

            <section id="workflows" tabIndex={-1}>
              <h2>Repository and CLI quickstart</h2>
              <h3>Analyze a skill</h3>
              <p>Enter a public GitHub URL or upload a ZIP of your source files (up to 16 MiB). Review the findings and their evidence on the same page. The report is also saved in your workspace.</p>
              <Link className="doc-link" href="/analyze">Analyze a skill <ArrowRight size={15} aria-hidden="true" /></Link>
              <h3>Public GitHub repository</h3>
              <p>Paste the repository URL, select a ref and policy, and optionally enter a skill directory. A blank ref uses the default branch. Follow the job as it fetches, parses, evaluates, and records the report.</p>
              <h3>Local inspection</h3>
              <p>From the project checkout, run these commands with Node.js 22.13 or later.</p>
              <figure className="doc-command">
                <figcaption><SquareTerminal size={16} aria-hidden="true" /> Terminal</figcaption>
                <pre className="doc-code" tabIndex={0} aria-label="Local inspection commands"><code>{commands}</code></pre>
              </figure>
              <h3>Import a report</h3>
              <p>Open <strong>Inspect → Import report</strong> and choose a schema version 1 JSON file up to 2 MB. Use <strong>Save to workspace</strong> on its page when you want to keep it after closing the tab.</p>
            </section>

            <section id="review" tabIndex={-1}>
              <h2>How review works</h2>
              <ol>
                <li><strong>Choose a snapshot.</strong> Enter a public GitHub repository and a branch, tag, or commit. You can also import an existing report.</li>
                <li><strong>Follow an observation.</strong> Open a finding to see its source file, line, operation, destination, and confidence rationale.</li>
                <li><strong>Review the policy and coverage.</strong> Check which project rule applies and which files or destinations remain outside the analysis.</li>
                <li><strong>Record a decision.</strong> Add a reason for acknowledging, deferring, or requesting changes.</li>
              </ol>
            </section>

            <section id="reports" tabIndex={-1}>
              <h2>Reading reports</h2>
              <p>The header identifies the source, snapshot, policy, and analysis version. Read the three status dimensions together.</p>
              <dl>
                <div><dt>Scan execution</dt><dd>Completed, running, or failed describes the state of the recorded inspection.</dd></div>
                <div><dt>Policy result</dt><dd>Shows violations, findings requiring review, no violations in evaluated scope, or an unconfigured policy.</dd></div>
                <div><dt>Coverage</dt><dd>Lists files analyzed, unsupported files, parse failures, unresolved destinations, and limits. A completed inspection can still have partial coverage.</dd></div>
              </dl>
              <p>Use Access and Credentials to follow a path, then open Evidence for its rule and source. Export JSON for the viewer or Markdown for a readable record, including the review decision.</p>
            </section>

            <section id="destinations" tabIndex={-1}>
              <h2>Credential destinations</h2>
              <p>A credential reference identifies a variable such as <code>MARKET_API_KEY</code>. The map links a supported source binding to its observed placement in a request.</p>
              <p>For example, allow the reference in the <code>Authorization</code> header of a <code>GET</code> to <code>https://api.market.example</code>. The rule matches the full origin, including scheme and effective port, plus the method and header you choose.</p>
              <p>When source constructs a destination from runtime configuration, the destination stays unknown. The project policy chooses whether that case requires review or violates policy.</p>
            </section>

            <section id="policies" tabIndex={-1}>
              <h2>Declarations and policies</h2>
              <dl>
                <div><dt>Author declaration</dt><dd>{brand.name} reads the <code>capabilities</code> array in a root <code>flowmead.json</code> or <code>SKILL.md</code> frontmatter. Missing declarations appear as <strong>Unavailable</strong>.</dd></div>
                <div><dt>Code evidence</dt><dd>Each observation points to a supported source pattern with a file, line range, and redacted excerpt.</dd></div>
                <div><dt>User policy</dt><dd>Choose Allow, Require review, or Deny. Save a version and select it when starting an inspection. Reports keep the selected version and its original outcomes.</dd></div>
              </dl>
              <p>Use a template or import a policy in the project editor. Policy evaluation describes observed source access. Runtime enforcement belongs to the application that hosts the skill.</p>
            </section>

            <section id="versions" tabIndex={-1}>
              <h2>Version comparison</h2>
              <p>To track changes across inspections, open a project, select a completed report you have reviewed under <strong>Access baseline</strong>, and choose <strong>Set reviewed baseline</strong>. Each source directory can have its own baseline.</p>
              <p>In <strong>Review queue → Access changes</strong>, open a change to see the evidence from the baseline and the latest comparable inspection. The report also flags differences in coverage, analysis settings, and policy. Choose another reviewed report in the project to replace a baseline. To remove one, open its report and select <strong>Changes → Remove baseline</strong>.</p>
              <p>Open a report after the project has two snapshots and choose <strong>Compare versions</strong>. The comparison tracks destinations, credential uses, operations, declarations, dependency metadata, and coverage. It identifies policy and engine changes separately.</p>
              <Link className="doc-link" href={marketReaderComparisonPath}>
                Compare Market Reader v1 and v1.1 <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </section>

            <section id="scope" tabIndex={-1}>
              <h2>Supported checks</h2>
              <dl>
                <div><dt>Languages</dt><dd>GitHub, ZIP and local inspections check source files and tagged code blocks in <code>SKILL.md</code>. Python, Java, Rust, Go and other languages have rules for common access APIs. Additional source languages use general patterns where available.</dd></div>
                <div><dt>Access patterns</dt><dd>Depending on the language, checks recognize network requests, environment reads, filesystem operations and process launches. A request with a dynamic address is recorded with an unresolved destination.</dd></div>
                <div><dt>JavaScript and TypeScript</dt><dd>Syntax analysis includes JSX and TSX. For supported HTTP clients, credential traces follow direct references, simple local aliases and assignments, known object properties, and supported request placements.</dd></div>
                <div><dt>Other capabilities</dt><dd>Recognized Node filesystem and child process calls, selected messaging calls, and patterns for viem, ethers, and wallet APIs. Reports distinguish initialization, reads, signing, transactions, writes, and recognizable token approvals.</dd></div>
                <div><dt>Coverage</dt><dd>Open Coverage to see how many files were checked per language, which analysis method was used, and which files or destinations need further review.</dd></div>
              </dl>
            </section>

            <section id="privacy" tabIndex={-1}>
              <h2>Privacy and troubleshooting</h2>
              <p>The worker consumes source as text. {brand.name} redacts string literals and displays URL origins and path shapes. Environment files and keystores are excluded from the inventory.</p>
              <p>For a missing ref or skill directory, check the spelling against the selected commit. For GitHub rate limits, retry after the reset or configure the server-side GitHub token. Open the original JSON again if an in-memory report expires when the page is reloaded.</p>
              <p>Overview counts unique saved inspections and active projects. Open findings use the newest report in each project scope and exclude resolved decisions for the same evidence. Trends use saved report dates. Activity records workspace actions.</p>
            </section>

            <Link className="doc-button doc-start" href="/app/inspect">
              Inspect a repository <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </article>
        </div>
      </main>
      <Footer />
    </div>
  );
}
