import Link from "next/link";
import { BrandMark, Wordmark } from "@/components/BrandMark";
import { flowmeadGrassImage, flowmeadHillImage } from "./assets";
import { Icon } from "./icons";

const customers = [
  ["zentiq", "zentiq"],
  ["Pagewell", "pagewell"],
  ["Clovr", "clovr"],
  ["Unibit", "unibit"],
  ["Cronda", "cronda"],
  ["Orbyn", "orbyn"],
];

function CustomerLogos({ repeat = false }: { repeat?: boolean }) {
  return (
    <ul className="logo-group" aria-hidden={repeat || undefined}>
      {customers.map(([name, symbol]) => (
        <li className="customer" key={name}><Icon name={symbol} />{name}</li>
      ))}
    </ul>
  );
}

function CustomerMarquee() {
  return (
    <div className="marquee" aria-label="Example team logos">
      <div className="marquee-track">
        <CustomerLogos />
        <CustomerLogos repeat />
      </div>
    </div>
  );
}

function CardGrass({ src }: { src: string }) {
  // The supplied CDN image is already sized and is used directly for the grass layer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="card-grass" src={src} alt="" loading="lazy" decoding="async" />;
}

function WorkflowDemo() {
  return (
    <div className="dashboard-position" id="product" role="region" aria-label="Interactive Flowmead workflow demo" tabIndex={-1}>
      <div className="dashboard-entrance">
        <div className="dashboard">
          <aside className="sidebar" aria-label="Demo sidebar">
            <div className="sidebar-title"><span className="mini-brand"><BrandMark className="icon" /></span>Flowmead<Icon name="panel" line /></div>
            <div className="fake-search"><Icon name="search" line />Search… <kbd>⌘ F</kbd></div>
            <span className="sidebar-label">OVERVIEW</span>
            <ul className="sidebar-links">
              <li><Icon name="home" line />Home</li>
              <li className="current"><Icon name="workflow" line />Workflow</li>
              <li><Icon name="key" line />Credentials</li>
              <li><Icon name="template" line />Templates</li>
            </ul>
          </aside>
          <div className="dashboard-main">
            <div className="workspace-top">
              <div className="breadcrumbs">Projects <span>/</span> HR Management <span>/</span> <b>All Workflows</b></div>
              <div className="top-actions" aria-hidden="true">
                <span className="round-action"><Icon name="chat" line /></span>
                <span className="round-action"><Icon name="bell" line /></span>
                <span className="insight">Get AI Insight <Icon name="sparkle" line /></span>
                <span className="avatar avatar-four"></span>
              </div>
            </div>

            <div className="work-area">
              <span className="sr-only" id="workflow-instructions">Drag a step or use the arrow keys to move it.</span>
              <div className="workflow-viewport">
                <div className="workflow-plane">
                  <svg className="connections" aria-hidden="true"><path id="stop-connector" /><path id="validate-connector" /></svg>
                  <button className="workflow-node node-trigger" type="button" aria-describedby="workflow-instructions">
                    <span className="node-header"><Icon name="bolt" line />Trigger<Icon name="dots" line className="node-menu" /></span>
                    <span className="node-description">New employee record created</span>
                  </button>
                  <button className="workflow-node node-stop" type="button" aria-describedby="workflow-instructions"><span className="node-status"><Icon name="cross" line /></span>Stop and notify HR</button>
                  <button className="workflow-node node-validate" type="button" aria-describedby="workflow-instructions">
                    <span className="node-header"><Icon name="scan" line />Validate<Icon name="dots" line className="node-menu" /></span>
                    <span className="node-description">Validate employee data</span>
                  </button>
                </div>
              </div>
              <div className="workspace-toolbar">
                <span className="plain-icon" aria-hidden="true"><Icon name="back" line /></span>
                <strong>Employee Onboarding</strong>
                <span className="draft">DRAFT</span>
                <div className="toolbar-actions">
                  <span className="save-status" role="status"><Icon name="refresh" line /><span>Saved just now</span></span>
                  <div className="avatar-stack" aria-hidden="true"><span className="avatar"></span><span className="avatar avatar-two"></span><span className="avatar avatar-three"></span></div>
                  <span className="toolbar-divider" aria-hidden="true"></span>
                  <button className="tool-pill save-draft" type="button">Save Draft</button>
                  <button className="tool-pill publish" type="button" aria-pressed="false">Publish</button>
                  <span className="plain-icon toolbar-menu" aria-hidden="true"><Icon name="dots" line /></span>
                </div>
              </div>
              <div className="workspace-control history">
                <button className="plain-icon undo" type="button" aria-label="Reset steps and zoom"><Icon name="undo" line /></button>
                <button className="plain-icon redo" type="button" aria-label="Restore previous steps and zoom" disabled><Icon name="redo" line /></button>
              </div>
              <span className="drag-hint" aria-hidden="true"><Icon name="move" line />Drag the steps</span>
              <div className="workspace-control zoom">
                <button className="plain-icon zoom-out" type="button" aria-label="Zoom out"><Icon name="minus" line /></button>
                <output aria-label="Workflow zoom">80%</output>
                <button className="plain-icon zoom-in" type="button" aria-label="Zoom in"><Icon name="plus" line /></button>
              </div>
              <aside className="validation-panel" aria-label="Validate step settings">
                <div className="validation-title"><span className="validation-icon"><Icon name="scan" line /></span><strong>Validate</strong><span className="plain-icon" aria-hidden="true"><Icon name="cross" line /></span></div>
                <div className="validation-field">Validate employee data <Icon name="pencil" line /></div>
                <span className="validation-label">Next Step</span>
                <div className="validation-field">Notify people team <Icon name="down" line /></div>
              </aside>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FlowmeadHero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <header className="site-header">
        <Link href="/" aria-label="Flowmead home"><Wordmark /></Link>
        <nav className="nav-links" aria-label="Main navigation">
          <a href="#product">Product</a>
          <a href="#use-cases">Use cases</a>
          <Link href="/docs">Resources</Link>
        </nav>
        <div className="nav-actions">
          <Link className="nav-cta nav-cta--inspect" href="/app/inspect">Inspect a skill</Link>
          <Link className="nav-cta nav-cta--primary" href="/app">Get Started</Link>
        </div>
      </header>

      <div className="hero-copy">
        <span className="badge"><span className="badge-disc"><Icon name="layers" /></span>INTERACTIVE WORKFLOW TOUR</span>
        <h1 id="hero-title">Automation that<br />adapts to every team</h1>
        <p className="hero-summary">Every team runs processes that involve multiple tools, approvals, and manual steps.</p>
        <div className="hero-actions">
          <a className="explore" href="#use-cases">Explore Use Cases</a>
          <a className="tour" href="#product"><Icon name="play" />Take a product tour</a>
        </div>
      </div>

      <WorkflowDemo />

      <video className="wind-clip" muted playsInline preload="none" crossOrigin="anonymous" aria-hidden="true" />
      <div className="grass-fallback" aria-hidden="true"></div>
      <canvas className="grass-landscape" width={1440} height={617} aria-hidden="true" />

      <CustomerMarquee />
    </section>
  );
}

export function FlowmeadUseCases() {
  return (
    <section className="use-cases" id="use-cases" aria-labelledby="use-title">
      <span className="badge section-badge"><span className="badge-disc"><Icon name="layers" /></span>USE CASES</span>
      <div className="section-heading">
        <h2 id="use-title">Automation for<br />every department</h2>
        <p>Flowmead helps coordinate processes across departments while maintaining clarity and control.</p>
      </div>

      <div className="card-grid">
        <article className="use-card operations-card" aria-labelledby="operations-title">
          <svg className="card-lines" viewBox="0 0 500 446" preserveAspectRatio="none" fill="none" stroke="currentColor" aria-hidden="true">
            <circle cx="250" cy="171" r="113" /><circle cx="250" cy="171" r="148" /><path d="M-45 280C52 184 167 131 277 126s189 40 253 114M-27 162C84 76 185 56 294 63s175 37 236 90" />
          </svg>
          <CardGrass src={flowmeadHillImage} />
          <div className="operations-scene">
            <span className="ops-rod" aria-hidden="true"></span>
            <button className="ops-disc ops-briefcase" type="button" aria-label="Move the briefcase"><Icon name="briefcase" /></button>
            <button className="ops-disc ops-coins" type="button" aria-label="Move the coins"><Icon name="coins" /></button>
          </div>
          <div className="card-copy"><h3 id="operations-title">Business Operations</h3><p>Automatically routing actions and keeping operational processes moving.</p></div>
        </article>

        <article className="use-card finance-card" aria-labelledby="finance-title">
          <svg className="card-lines" viewBox="0 0 840 446" preserveAspectRatio="none" fill="none" stroke="currentColor" aria-hidden="true">
            <rect x="-107" y="74" width="859" height="180" rx="90" /><rect x="-133" y="47" width="912" height="234" rx="117" /><path d="M-26 219C199 31 581 32 865 183M63 303c166-73 400-69 633 39" />
          </svg>
          <CardGrass src={flowmeadHillImage} />
          <div className="finance-flow" aria-label="Automated invoice workflow">
            <button className="finance-step" type="button" data-comment="good flow">
              <span className="finance-step-title"><Icon name="bolt" line />Trigger<Icon name="dots" line className="node-menu" /></span>
              <span className="finance-step-description">New employee record created</span>
            </button>
            <span className="finance-link" aria-hidden="true"><span className="finance-spark"></span></span>
            <button className="finance-step" type="button" data-comment="ship it">
              <span className="finance-step-title"><Icon name="extract" line />Extract Data<Icon name="dots" line className="node-menu" /></span>
              <span className="finance-step-description">Capture Invoice Information</span>
            </button>
            <span className="finance-link" aria-hidden="true"><span className="finance-spark"></span></span>
            <button className="finance-step" type="button" data-comment="approved">
              <span className="finance-step-title"><Icon name="scan" line />Validate<Icon name="dots" line className="node-menu" /></span>
              <span className="finance-step-description">Validate employee data</span>
              <span className="field-tags"><span>name</span><span>email</span><span>type</span><span>date</span></span>
            </button>
          </div>
          <div className="finance-pointer" aria-hidden="true"><Icon name="pointer" /><span className="pointer-label"><span className="avatar avatar-five"></span><span className="pointer-comment">ship it</span></span></div>
          <div className="card-copy"><h3 id="finance-title">Finance &amp; Accounting</h3><p>Capture invoice data, validate purchase orders, and streamline financial approvals with automated processing.</p></div>
        </article>

        <article className="use-card sales-card" aria-labelledby="sales-title">
          <svg className="card-lines" viewBox="0 0 1350 446" preserveAspectRatio="none" fill="none" stroke="currentColor" aria-hidden="true">
            <rect x="491" y="32" width="882" height="338" rx="55" /><path d="M-64 353C210 134 417 117 666 172s403 65 717-101m-1417 266c283-140 476-153 714-105s426 38 698-115" />
          </svg>
          <CardGrass src={flowmeadGrassImage} />
          <div className="chart">
            <p className="chart-title" id="trend-title">Sample Lead Qualification Trend</p>
            <p className="chart-stat"><strong id="conversion">+18%</strong> Conversion Increase</p>
            <div className="chart-plot" role="slider" tabIndex={0} aria-labelledby="trend-title" aria-valuemin={38} aria-valuemax={260} aria-valuenow={124} aria-valuetext="124 leads, 18% conversion increase">
              <svg viewBox="0 0 720 210" preserveAspectRatio="none" aria-hidden="true">
                <defs><linearGradient id="trend-fill" x2="0" y2="1"><stop stopColor="#fff" stopOpacity=".21" /><stop offset="1" stopColor="#fff" stopOpacity=".035" /></linearGradient></defs>
                <path d="M0 209H720M0 150H720M0 91H720M0 32H720" fill="none" stroke="#fff" strokeOpacity=".115" vectorEffect="non-scaling-stroke" />
                <path id="curve-fill" fill="url(#trend-fill)" />
                <path className="curve" d="M9 181C47 181 77 160 123 159S180 163 220 141 272 108 313 110 366 115 405 96 456 68 495 69 549 70 585 49 653 32 711 19" />
              </svg>
              <span className="chart-drop" aria-hidden="true"></span><span className="chart-marker" aria-hidden="true"></span><span className="chart-tooltip" aria-hidden="true">124 leads</span>
            </div>
          </div>
          <div className="card-copy"><h3 id="sales-title">Sales &amp; CRM</h3><p>Qualify, score and route every lead the moment it arrives.</p></div>
        </article>
      </div>
    </section>
  );
}
