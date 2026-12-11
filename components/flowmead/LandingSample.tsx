"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, FileCode2, GitCompareArrows, KeyRound, ShieldCheck } from "lucide-react";
import { reviewService, type Report } from "@/lib/review";

export function LandingSample() {
  const [reports, setReports] = useState<Report[]>([]);
  const [version, setVersion] = useState("sample-market-reader-v11");
  const [findingId, setFindingId] = useState("");
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let mounted = true;
    void reviewService.loadSamples("market-reader").then(items => { if (mounted) setReports(items); })
      .catch(() => { if (mounted) setError("The sample inspection is unavailable."); });
    return () => { mounted = false; };
  }, [attempt]);
  const report = reports.find(item => item.id === version);
  const uses = report?.findings.filter(item => item.credential && item.destination) ?? [];
  const finding = uses.find(item => item.id === findingId) ?? uses.at(-1);
  return <section className="security-sample" id="product" aria-label="Interactive Market Reader sample">
    <div className="security-sample-plane" aria-hidden="true"/>
    <div className="security-sample-window">
      <header><div><FileCode2 size={18}/><span><strong>Market Reader</strong><small>Source sample</small></span></div>
        <div className="sample-versions" aria-label="Sample version">
          {reports.map(item => <button type="button" key={item.id} aria-pressed={version === item.id} onClick={() => { setVersion(item.id); setFindingId(""); }}>v{item.version}</button>)}
        </div></header>
      {finding ? <div className="sample-grid">
        <div className="sample-graph">
          <div className="sample-key"><KeyRound size={17}/><div><small>Credential reference</small><code>{finding.credential}</code></div></div>
          <div className="sample-destinations">{uses.map(item => <button key={item.id} type="button" aria-pressed={finding.id === item.id}
            onClick={() => setFindingId(item.id)}><span>{item.method} · {item.destination && new URL(item.destination).host}</span>
            <small data-risk={item.status}>{item.status === "violation" ? "Policy violation" : item.status === "match" ? "Within policy" : "Review required"}</small></button>)}</div>
        </div>
        <div className="sample-evidence">
          <span><ShieldCheck size={17}/> {finding.title}</span>
          <small>{finding.file}:{finding.line} · {finding.policyReference}</small>
          <pre tabIndex={0}><code>{finding.code}</code></pre>
          <Link href={`/app/reports/${report?.id}?tab=evidence&finding=${finding.id}`}>Open source evidence <ArrowRight size={14}/></Link>
        </div>
      </div> : <div className="sample-wait" role="status">{error || "Analyzing sample source…"}
        {error && <button type="button" onClick={() => { setError(""); retry(attempt + 1); }}>Try again</button>}</div>}
      <footer><Link href="/app/compare/sample-market-reader-v11"><GitCompareArrows size={15}/> Compare sample versions</Link></footer>
    </div>
  </section>;
}
