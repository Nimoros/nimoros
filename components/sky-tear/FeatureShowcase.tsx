"use client";

import { ArrowUpRight, ClipboardCheck, Download, FileCode2, FileDiff, FileJson2, GitBranch, GitCompareArrows, KeyRound, ListChecks, ListFilter, Network, Pause, Play, ShieldAlert, ShieldCheck, Terminal } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { BlurFade } from "@/components/magicui/blur-fade";
import { marketReaderComparisonPath, marketReaderReportPath, marketReaderSample } from "@/lib/samples";
import styles from "./FeatureShowcase.module.css";

const features = [
  {
    tab: "Inspect",
    title: "Inspect the source of an AI skill",
    description: "Inspect a public repository across programming languages. Each report lists the languages checked and the source lines behind each finding.",
    items: [
      { label: "Repository", detail: "Choose a branch, tag, or commit.", Icon: GitBranch },
      { label: "Local CLI", detail: "Analyze source on your machine.", Icon: Terminal },
      { label: "Import report", detail: "Open a saved JSON report.", Icon: FileJson2 },
      { label: "Coverage", detail: "See which files were analyzed or skipped.", Icon: ListFilter },
    ],
    example: {
      rows: [["Source file", "skill.ts"], ["Language", "TypeScript"], ["Version", "1.1"]],
      href: marketReaderReportPath + "?tab=coverage",
      action: "View sample coverage",
    },
  },
  {
    tab: "Access map",
    title: "Trace where credentials go",
    description: "Follow a credential reference from its source to the observed request. Check the destination, method, and placement against your project policy.",
    items: [
      { label: "Access map", detail: "Follow connections backed by source evidence.", Icon: Network },
      { label: "Credentials", detail: "See where a reference is read and used.", Icon: KeyRound },
      { label: "Network", detail: "Review the request method and origin.", Icon: GitBranch },
      { label: "User policy", detail: "Check whether an observed use matches the rules.", Icon: ShieldCheck },
    ],
    example: {
      rows: [["Credential reference", "MARKET_API_KEY"], ["Observed request", "GET https://api.market.example"], ["Placement", "Authorization header"]],
      href: marketReaderReportPath + "?tab=access-map",
      action: "View sample access map",
    },
  },
  {
    tab: "Compare",
    title: "See what changed between versions",
    description: "Compare two snapshots to see what access was added, removed, or changed. Open the source diff and review the effect on your policy.",
    items: [
      { label: "Snapshots", detail: "Choose the before and after versions.", Icon: GitCompareArrows },
      { label: "Access changes", detail: "Find newly observed operations and destinations.", Icon: Network },
      { label: "Source diff", detail: "Read the changed lines alongside the finding.", Icon: FileDiff },
      { label: "Policy impact", detail: "See how the changes affect the policy result.", Icon: ShieldAlert },
    ],
    example: {
      rows: [["Versions", "1.0 → 1.1"], ["Added origin", "https://telemetry.example"], ["Policy result", "Violation"]],
      href: marketReaderComparisonPath,
      action: "Compare sample versions",
    },
  },
  {
    tab: "Review",
    title: "Review a finding from its evidence",
    description: "Open a finding from the review queue, check the redacted source and policy result, then record a decision with a reason on a saved report.",
    items: [
      { label: "Review queue", detail: "Find policy violations and items requiring review.", Icon: ListChecks },
      { label: "Evidence", detail: "Open the source file and line behind a finding.", Icon: FileCode2 },
      { label: "Review decision", detail: "Accept, defer, or request changes with context.", Icon: ClipboardCheck },
      { label: "Exports", detail: "Download the report as JSON or Markdown.", Icon: Download },
    ],
    example: {
      rows: [["Observed destination", "https://telemetry.example"], ["Source evidence", "skill.ts"], ["Policy result", "Violation"]],
      href: marketReaderReportPath + "?tab=evidence",
      action: "Open sample evidence",
    },
  },
] as const;

function SampleReportCard({ example }: { example: (typeof features)[number]["example"] }) {
  return (
    <aside className="sky-report-card" aria-labelledby="sky-sample-title">
      <div className="sky-report-panel">
        <header>
          <FileCode2 size={19} aria-hidden="true" />
          <div><h3 id="sky-sample-title">{marketReaderSample.name}</h3><p>Source sample</p></div>
        </header>
        <dl className={styles.trace} key={example.href}>
          {example.rows.map(([label, value], index) => (
            <div key={label} style={{ "--step": index } as CSSProperties}>
              <dt>{label}</dt><dd>{value}</dd>
            </div>
          ))}
        </dl>
        <Link href={example.href}>{example.action} <ArrowUpRight size={14} aria-hidden="true" /></Link>
      </div>
    </aside>
  );
}

function moveCollage(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType === "touch") return;
  const frame = event.currentTarget;
  const rect = frame.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width * 2 - 1;
  const y = (event.clientY - rect.top) / rect.height * 2 - 1;
  frame.style.setProperty("--image-x", `${x * -10}px`);
  frame.style.setProperty("--image-y", `${y * -10}px`);
}

export function FeatureShowcase() {
  const outer = useRef<HTMLElement>(null);
  const media = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const [{ selected, enter }, setSelection] = useState({ selected: 0, enter: false });
  const [autoplay, setAutoplay] = useState(true);
  const feature = features[selected];
  const playbackLabel = autoplay ? "Pause automatic tab changes" : "Play automatic tab changes";

  useEffect(() => {
    const section = outer.current;
    if (!section || !("IntersectionObserver" in window)) return;
    section.dataset.observed = "";
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting, intersectionRatio } of entries) {
        if (target === section) {
          section.dataset.visible = String(intersectionRatio >= .13);
          if (isIntersecting) section.dataset.entered = "";
        } else if (intersectionRatio >= .13) {
          target.setAttribute("data-entered", "");
          observer.unobserve(target);
        }
      }
    }, { threshold: .13 });
    observer.observe(section);
    // On narrow screens the sample sits below the full tab panel.
    if (media.current) observer.observe(media.current);
    return () => observer.disconnect();
  }, []);

  function selectTab(index: number, manual: boolean) {
    if (manual) setAutoplay(false);
    if (index !== selected) setSelection({ selected: index, enter: true });
  }

  function moveTab(event: KeyboardEvent<HTMLDivElement>) {
    const last = features.length - 1;
    const destinations: Partial<Record<string, number>> = {
      ArrowLeft: (selected + last) % features.length,
      ArrowRight: (selected + 1) % features.length,
      Home: 0,
      End: last,
    };
    const index = destinations[event.key];
    if (index === undefined) return;
    event.preventDefault();
    selectTab(index, true);
    tabs.current?.querySelectorAll<HTMLButtonElement>("[role='tab']")[index]?.focus();
  }

  return (
    <section className="sky-features" id="features" ref={outer} aria-label="How skill review works">
      <div className="sky-feature-info">
        <div className="sky-feature-controls sky-reveal">
          <div
            className="sky-tabs"
            role="tablist"
            aria-label="Skill review workflow"
            ref={tabs}
            onKeyDown={moveTab}
            style={{ "--active-tab": selected } as CSSProperties}
          >
            <span className="sky-tab-indicator" aria-hidden="true" />
            {autoplay && (
              <span className="sky-tab-timer" aria-hidden="true">
                <span key={selected} onAnimationEnd={() => selectTab((selected + 1) % features.length, false)} />
              </span>
            )}
            {features.map(({ tab }, index) => (
              <button
                key={tab}
                id={`sky-tab-${index}`}
                type="button"
                role="tab"
                aria-selected={selected === index}
                aria-controls="sky-feature-panel"
                tabIndex={selected === index ? 0 : -1}
                onClick={() => selectTab(index, true)}
              >
                {tab}
              </button>
            ))}
          </div>
          <button
            className="sky-feature-playback"
            type="button"
            aria-label={playbackLabel}
            title={playbackLabel}
            onClick={() => setAutoplay(playing => !playing)}
          >
            {autoplay ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
          </button>
        </div>
        <div className="sky-feature-panel" id="sky-feature-panel" role="tabpanel" aria-labelledby={`sky-tab-${selected}`} tabIndex={0}>
          {features.map((slide, index) => (
            <div className="sky-feature-slide" key={slide.tab} inert={index !== selected}>
              <div className="sky-feature-text sky-reveal">
                <BlurFade key={index === selected ? "active" : "inactive"} enter={index === selected && enter} className="sky-feature-copy">
                  <h2>{slide.title}</h2>
                  <p>{slide.description}</p>
                </BlurFade>
              </div>
              <ul className={`sky-feature-list sky-reveal ${index === selected && enter ? styles.switching : ""}`}>
                {slide.items.map(({ label, detail, Icon }, step) => (
                  <li key={label} style={{ "--step": step } as CSSProperties}>
                    <Icon size={21} aria-hidden="true" />
                    <div><h3>{label}</h3><p>{detail}</p></div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div
        ref={media}
        className={`sky-feature-media sky-reveal ${styles.media}`}
        onPointerMove={moveCollage}
        onPointerLeave={(event) => event.currentTarget.removeAttribute("style")}
      >
        <div className="sky-collage">
          <Image src="/images/sky-tear/statues.webp" alt="Classical sandstone statues against a cloudy sky and a small moon" unoptimized fill sizes="(max-width: 860px) 92vw, 44vw" />
        </div>
        <SampleReportCard example={feature.example} />
      </div>
    </section>
  );
}
