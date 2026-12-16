import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, FileCode2, SquareTerminal } from "lucide-react";
import { marketingFontClassName } from "@/app/fonts/marketing";
import { MarketingHeader } from "@/components/marketing/MarketingHeader";
import { Footer } from "@/components/marketing/Footer";
import { brand } from "@/lib/brand";
import { publicMetadata } from "@/lib/server/site-metadata";
import { marketReaderComparisonPath } from "@/lib/samples";
import { DocsOutline } from "./DocsOutline";
import "./docs.css";

export const metadata: Metadata = publicMetadata("/docs", "Documentation",
  "Learn how to inspect AI agent skills, trace credential use, set project policies, and compare versions in NIMOROS.");
export const viewport: Viewport = { colorScheme: "light", themeColor: brand.ink };

const sections = [
  ["overview", "Overview"],
  ["workflows", "Repository and CLI quickstart"],
  ["installed", "Installed skills and integrity"],
  ["monitoring", "Monitoring and alerts"],
  ["analyst", "Evidence explanations"],
  ["review", "How review works"],
  ["reports", "Reading reports"],
  ["destinations", "Credential destinations"],
  ["policies", "Declarations and policies"],
  ["versions", "Version comparison"],
  ["ci", "Pull request checks"],
  ["explorer", "Public explorer"],
  ["runtime", "Isolated local runtime"],
  ["scope", "Supported checks"],
  ["privacy", "Privacy and troubleshooting"],
] as const;

const commands = `npm install
npm run nimoros -- inspect samples/market-reader/v1 --policy samples/market-reader/policy.json --out before.json
npm run nimoros -- inspect samples/market-reader/v1.1 --policy samples/market-reader/policy.json --out after.json
npm run nimoros -- compare before.json after.json --out changes.json
npm run nimoros -- check samples/market-reader/v1 --policy samples/market-reader/policy.json`;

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
              <p>Paste a public GitHub repository or folder URL, or upload a ZIP of up to 16 MiB. A link ending in <code>/tree/main/skills/my-skill</code> limits the analysis to that folder on <code>main</code>. Use a commit SHA in place of <code>main</code> to check a specific version. The report opens on the analysis page and is saved in your workspace.</p>
              <Link className="doc-link" href="/analyze">Analyze a skill <ArrowRight size={15} aria-hidden="true" /></Link>
              <h3>Public GitHub repository</h3>
              <p>Paste the repository URL, select a ref and policy, and optionally enter a skill directory. A blank ref uses the default branch. For a branch name containing a slash, enter it separately in the branch field so the slash stays part of the name.</p>
              <h3>Local inspection</h3>
              <p>From the project checkout, run these commands with Node.js 22.13 or later.</p>
              <figure className="doc-command">
                <figcaption><SquareTerminal size={16} aria-hidden="true" /> Terminal</figcaption>
                <pre className="doc-code" tabIndex={0} aria-label="Local inspection commands"><code>{commands}</code></pre>
              </figure>
              <h3>Import a report</h3>
              <p>Open <strong>Inspect → Import report</strong> and choose a schema version 1 JSON file up to 2 MB. Use <strong>Save to workspace</strong> on its page when you want to keep it after closing the tab.</p>
            </section>

            <section id="installed" tabIndex={-1}>
              <h2>Installed skills and integrity</h2>
              <p>Run <code>npm run nimoros -- scan --path ./skill --json --out inventory.json</code> on the device that holds the skill. Open Installed skills, preview the file, then choose Save inventory to keep it. A manual import records the observation with unverified integrity.</p>
              <p>Use <code>approve --path ./skill</code> to read the findings and exact manifest digest. Confirm the reviewed digest locally, then run <code>verify --path ./skill</code> to see added, removed and changed files. Pairing is optional. A paired device can preview a sync and send the sanitized inventory on confirmation.</p>
              <p>Integrity compares installed bytes to an approval. Policy evaluates access, coverage records what the analyzer inspected, and upstream status tracks a repository revision. Each answers a different question.</p>
              <Link className="doc-link" href="/app/installed">Open installed skills <ArrowRight size={15} aria-hidden="true" /></Link>
            </section>

            <section id="monitoring" tabIndex={-1}>
              <h2>Monitoring and alerts</h2>
              <p>Open an accepted GitHub report and choose Watch skill. Select the moving branch, tag, or latest stable release, the policy version, and the check interval. Monitoring keeps the reviewed commit as the comparison point. Each successful check records the revision and time.</p>
              <p>Run <code>npm run monitor:once</code> from the configured server checkout to process due checks and notification deliveries. Schedule that command regularly for continuous checks. Check now queues a watch for the next worker run.</p>
              <p>In Alerts, follow Review evidence to the finding or comparison. Acknowledging or snoozing changes the alert status. Integrations lets you opt in to Telegram, Discord, email, or a signed webhook and inspect delivery failures.</p>
              <Link className="doc-link" href="/app/access-map">Explore access across skills <ArrowRight size={15} aria-hidden="true" /></Link>
            </section>

            <section id="analyst" tabIndex={-1}>
              <h2>Evidence explanations</h2>
              <p>Choose Explain on a saved report or Explain comparison on a pair of snapshots. Ask about credential destinations, policy results, changes, wallet operations, or coverage. Each cited observation opens its file and line in the selected report.</p>
              <p>The default answer is generated locally. With a configured OpenAI model, you can opt in for one question to rank the supporting evidence. The provider receives temporary IDs and classifications. NIMOROS keeps the question, source text, paths, domains and credential names in the workspace. If the provider fails or returns an unknown citation, the local answer remains available.</p>
              <Link className="doc-link" href="/app/analyst">Open the security analyst <ArrowRight size={15} aria-hidden="true" /></Link>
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
                <div><dt>Author declaration</dt><dd>{brand.name} reads the <code>capabilities</code> array in a root <code>flowmead.json</code> or <code>SKILL.md</code> frontmatter. Missing declarations appear as <strong>Unknown</strong> in the capability comparison.</dd></div>
                <div><dt>Code evidence</dt><dd>Each observation points to a supported source pattern with a file, line range, and redacted excerpt.</dd></div>
                <div><dt>User policy</dt><dd>Choose Allow, Require review, or Deny. Save a version and select it when starting an inspection. Reports keep the selected version and its original outcomes.</dd></div>
              </dl>
              <p>Use a template or import a policy in the project editor. Static policy evaluation describes observed source access. The opt-in local runtime enforces permissions for modules started through its CLI.</p>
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

            <section id="ci" tabIndex={-1}>
              <h2>Pull request checks</h2>
              <p>The CI scanner compares candidate source with the base snapshot using the policy from the base revision. The result counts new and pre-existing access, reports policy violations and coverage, and annotates reviewed source lines that changed.</p>
              <p>Put the trusted policy in <code>.nimoros/policy.json</code> on the base branch. From the scanner checkout, run <code>npm run nimoros -- ci ./candidate --base ./base --sarif review.sarif</code>. The reusable GitHub Actions workflow stores a SARIF artifact for the inspected head commit.</p>
              <p>Set the review and partial-coverage thresholds in the base branch’s <code>.nimoros/ci.json</code>. A repository administrator can make the resulting check required in branch protection.</p>
            </section>

            <section id="explorer" tabIndex={-1}>
              <h2>Public explorer</h2>
              <p>Browse <Link href="/explore">global skills</Link> by name, author, description or publisher. Open <strong>Details</strong> to see the original description, source revision and exact counts. Installs come from skills.sh. GitHub forks cover the entire repository.</p>
              <p>Select <strong>Rate</strong> to give a skill one to five stars. Each workspace can change or remove its vote. Only the average and vote count are public. Choose <strong>Inspect</strong> to review the listed revision and folder in your workspace.</p>
              <p>Open a saved GitHub inspection and choose <strong>Preview public snapshot</strong>. Review the exact fields, check the consent box, and choose <strong>Confirm publication</strong>. The server verifies public access to the repository and commit before publication.</p>
              <p>The public ruleset describes observed access and coverage. Each snapshot has its own commit, evidence references, comparison history and badge. To remove it from the explorer and disable the badge, return to the workspace report and choose <strong>Withdraw snapshot</strong>.</p>
              <Link className="doc-link" href="/explore#published-snapshots">Search public snapshots <ArrowRight size={15} aria-hidden="true" /></Link>
            </section>

            <section id="runtime" tabIndex={-1}>
              <h2>Isolated local runtime</h2>
              <p>Use <code>npm run nimoros -- runtime status</code> on the device that holds your approved module. Isolated execution is disabled by default. The local runner checks the approval digest, tests its WebAssembly backend, and asks for permission before performing a supported broker request. Terminal activity shows the response to each request.</p>
              <p>Use <kbd>Ctrl+C</kbd> in the runner to stop an active run. Export the local history with <code>npm run nimoros -- runtime audit --json --out audit.json</code>. Open it in Runtime activity to inspect the events and exact approved skill and policy digests. A static inspection describes code patterns. A runtime audit records a particular execution through the local runner.</p>
              <Link className="doc-link" href="/app/runtime">Open runtime activity <ArrowRight size={15} aria-hidden="true" /></Link>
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
              <p><Link href="/privacy">Read about upload handling, retention and removal</Link> or change your <Link href="/app/settings">data controls</Link>.</p>
              <p>The worker consumes source as text. {brand.name} redacts string literals and displays URL origins and path shapes. Environment files and keystores are excluded from the inventory.</p>
              <p>For a missing ref or skill directory, check the spelling against the selected commit. If GitHub limits API requests, try a pinned skill in <Link href="/explore">Explore</Link>, <Link href="/analyze">upload a ZIP</Link>, or retry at the time shown. Server operators can set <code>GITHUB_TOKEN</code> for higher API limits on workspace inspections.</p>
              <p>Open the original JSON again if an in-memory report expires when the page is reloaded.</p>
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
