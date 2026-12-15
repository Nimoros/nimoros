import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowRight, ArrowUpRight, ChevronDown, Files, GitCompareArrows, Network, ScanLine } from "lucide-react";
import { GlareHover } from "@/components/magicui/landing-effects";
import { brand } from "@/lib/brand";
import { marketReaderComparisonPath, marketReaderReportPath } from "@/lib/samples";
import { FeatureShowcase } from "./FeatureShowcase";
import { LandingNav } from "./LandingActions";
import { GitHubLink, LandingBrand } from "./LandingLinks";
import { InspectionStart } from "./InspectionStart";
import { MarketReaderComparison } from "./MarketReaderComparison";
import { TornSky } from "./TornSky";

const workflowLinks = [
  { label: "Inspect", href: "/app/inspect", Icon: ScanLine },
  { label: "Access map", href: marketReaderReportPath + "?tab=access-map", Icon: Network },
  { label: "Compare versions", href: marketReaderComparisonPath, Icon: GitCompareArrows },
  { label: "Reports", href: "/app/reports", Icon: Files },
] as const;

const modelEcosystems = [
  { name: "Claude", logo: "claude" },
  { name: "OpenAI", logo: "openai" },
  { name: "Gemini", logo: "gemini" },
  { name: "Qwen", logo: "qwen" },
  { name: "DeepSeek", logo: "deepseek" },
  { name: "Mistral", logo: "mistral" },
] as const;

function ModelEcosystems() {
  return (
    <section className="sky-models" aria-labelledby="sky-models-title">
      <div className="sky-models-intro">
        <h2 id="sky-models-title">AI model ecosystems</h2>
        <p>Review skill code for any model.</p>
      </div>
      <ul className="sky-models-list" role="list">
        {modelEcosystems.map(({ name, logo }, index) => (
          <li key={logo} data-model={logo} style={{ "--step": index } as CSSProperties}>
            <Image src={`/images/models/${logo}.svg`} alt="" width={25} height={25} unoptimized />
            <span>{name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WorkflowLinks() {
  return (
    <nav className="sky-workflow-strip" aria-label="Inspection workflow">
      {workflowLinks.map(({ label, href, Icon }) => (
        <Link key={href} href={href} className="magicui-glare-target">
          <Icon size={20} aria-hidden="true" />
          {label}
          <GlareHover />
        </Link>
      ))}
    </nav>
  );
}

function Hero() {
  return (
    <section className="sky-masthead" aria-labelledby="sky-hero-title">
      <LandingNav />
      <div className="sky-hero-layout">
        <div className="sky-hero-copy">
          <h1 id="sky-hero-title">
            <span>See what your</span>{" "}
            <span>AI skills can <span className="sky-emphasis">access.
              <svg aria-hidden="true" viewBox="0 0 200 16" preserveAspectRatio="none">
                <path d="M2 13Q82 -4 197 7Q140 5 80 14" pathLength="1" />
              </svg>
            </span></span>
          </h1>
          <p>Review file access, network requests, and credential use before you install or update a skill.</p>
          <div className="sky-hero-actions">
            <Link className="sky-hero-link magicui-glare-target" href="/analyze">
              Analyze a skill <ArrowUpRight size={18} aria-hidden="true" />
              <GlareHover />
            </Link>
            <Link className="sky-sample-link" href={marketReaderReportPath}>
              Explore a sample report <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <TornSky scene="hero" />
      </div>
      <ModelEcosystems />
    </section>
  );
}

function NightBand() {
  return (
    <TornSky scene="night">
      <div className="sky-night-content">
        <div className="sky-night-copy">
          <h2 id="sky-night-title">
            <span className="sky-line"><span>Review changes</span></span>{" "}
            <span className="sky-line"><span>before you update.</span></span>
          </h2>
          <p>Market Reader v1.1 adds a telemetry request that uses the same API key as the pricing service. See why the sample policy flags it.</p>
        </div>
        <MarketReaderComparison />
      </div>
    </TornSky>
  );
}

function InspectionFaq() {
  return (
    <section className="sky-faq" aria-labelledby="sky-faq-title">
      <div>
        <h2 id="sky-faq-title">Inspection FAQ</h2>
        <Link className="sky-faq-guide" href="/docs">Read the documentation <ArrowUpRight size={15} aria-hidden="true" /></Link>
      </div>
      <div className="sky-faq-list">
        <details open>
          <summary>Does NIMOROS run the skill during inspection?<ChevronDown size={18} aria-hidden="true" /></summary>
          <p>No. NIMOROS analyzes source code and <code>SKILL.md</code> instructions without running the skill. Each report shows the evidence behind its findings and identifies gaps in coverage.</p>
        </details>
        <details>
          <summary>Which files can NIMOROS inspect?<ChevronDown size={18} aria-hidden="true" /></summary>
          <p>It checks source files across languages, including Python, Java, Rust, Go, JavaScript and TypeScript, as well as tagged code blocks in <code>SKILL.md</code>.</p>
        </details>
        <details>
          <summary>When is my imported report saved?<ChevronDown size={18} aria-hidden="true" /></summary>
          <p>A local JSON report stays in the current browser tab until you choose <strong>Save to workspace</strong> to keep a copy.</p>
        </details>
      </div>
    </section>
  );
}

function LandingFooter() {
  return (
    <footer className="sky-footer">
      <div className="sky-footer-main">
        <LandingBrand />
        <nav aria-label="Footer navigation">
          <Link href="/explore">Explorer</Link>
          <Link href="/docs">Documentation</Link>
          <Link href="/app">Workspace</Link>
          <Link href="/privacy">Privacy</Link>
        </nav>
      </div>
      <div className="sky-footer-meta">
        <p>© 2026 {brand.name}</p>
        <div className="sky-footer-social">
          <GitHubLink />
          <a href="https://x.com/nimorosai" target="_blank" rel="noopener noreferrer"
            aria-label="NIMOROS on X (@nimorosai, opens in a new tab)">
            <svg aria-hidden="true" width="16" height="17" viewBox="0 0 1200 1227" fill="currentColor">
              <path d="M714.163 519.284L1160.89 0H1055.03L667.137 450.887L357.328 0H0L468.492 681.821L0 1226.37H105.866L515.491 750.218L842.672 1226.37H1200L714.137 519.284H714.163ZM569.165 687.828L521.697 619.934L144.011 79.6944H306.615L611.412 515.685L658.88 583.579L1055.08 1150.3H892.476L569.165 687.854V687.828Z"/>
            </svg>
            @nimorosai
          </a>
        </div>
      </div>
    </footer>
  );
}

export function SkyTearLanding({ fontClassName }: { fontClassName: string }) {
  return (
    <div className={`sky-tear ${fontClassName}`}>
      <main id="main-content" tabIndex={-1}>
        <Hero />
        <WorkflowLinks />
        <FeatureShowcase />
        <NightBand />
        <InspectionStart />
        <InspectionFaq />
      </main>
      <LandingFooter />
    </div>
  );
}
