"use client";

import Link from "next/link";
import { ArrowUpRight, FileText, LoaderCircle, Plus } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Report } from "@/lib/model";
import { marketReaderReportPath } from "@/lib/samples";
import { reviewService } from "@/lib/store";
import { AnalyzeComposer } from "./AnalyzeComposer";
import { AnalysisResult } from "./AnalysisResult";
import styles from "./analyze.module.css";

const reportChange = "analyze-report-change";

function subscribeToReport(listener: () => void) {
  window.addEventListener("popstate", listener);
  window.addEventListener(reportChange, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener(reportChange, listener);
  };
}

function currentReport() {
  return new URLSearchParams(window.location.search).get("report") || "";
}

function selectReport(id: string) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("report", id);
  else url.searchParams.delete("report");
  window.history.pushState(null, "", url);
  window.dispatchEvent(new Event(reportChange));
}

function SavedResult({ id }: { id: string }) {
  const [result, setResult] = useState<{ report: Report } | { error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const headingRegion = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const request = new AbortController();
    reviewService.getReport(id, request.signal).then(report => {
      if (!request.signal.aborted) setResult({ report });
    }).catch((cause: unknown) => {
      if (!request.signal.aborted) setResult({ error: cause instanceof Error ? cause.message : "Could not load the report." });
    });
    return () => request.abort();
  }, [id, attempt]);

  useEffect(() => {
    if (result) headingRegion.current?.focus({ preventScroll: true });
  }, [result]);

  if (result && "report" in result) return (
    <div ref={headingRegion} tabIndex={-1} role="region" aria-labelledby="analysis-result-title" className={styles.reading}>
      <AnalysisResult report={result.report} />
    </div>
  );

  if (!result) {
    return <p role="status" className={styles.notice}><LoaderCircle size={19} aria-hidden="true" /> Loading your report…</p>;
  }
  return (
    <div className={styles.notice}>
      <h2>Report unavailable</h2>
      <p role="alert">{result.error}</p>
      <button type="button" onClick={() => { setResult(null); setAttempt(value => value + 1); }}>Try again</button>
    </div>
  );
}

export function AnalyzeSession({ brand }: { brand: ReactNode }) {
  const id = useSyncExternalStore(subscribeToReport, currentReport, () => "");
  const startedNew = useRef(false);
  const entry = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!id && startedNew.current) {
      entry.current?.querySelector<HTMLInputElement>("input[name=repository]")?.focus();
      startedNew.current = false;
    }
  }, [id]);

  return (
    <>
      <header className={styles.bar}>
        {brand}
        <nav aria-label="Main navigation">
          <Link href="/explore" className={styles.explorer}>Explorer</Link>
          <Link href="/docs" className={styles.docs}>Documentation</Link>
          {id ? (
            <button type="button" className={styles.navAction} onClick={() => {
              startedNew.current = true;
              selectReport("");
            }}>
              <Plus size={16} aria-hidden="true" /> New analysis
            </button>
          ) : (
            <Link href="/app" className={styles.navAction}>Workspace <ArrowUpRight size={16} aria-hidden="true" /></Link>
          )}
        </nav>
      </header>
      {id ? (
        <div className={styles.resultLayout}>
          <SavedResult key={id} id={id} />
        </div>
      ) : (
        <div ref={entry} className={styles.content}>
          <div className={styles.intro}>
            <h1 id="analyze-title"><span>Analyze</span>{" "}<span className={styles.titleAccent}>a skill</span></h1>
            <p>Review file access, credential&nbsp;use, and network&nbsp;requests.</p>
          </div>
          <AnalyzeComposer onComplete={selectReport} />
          <Link href={marketReaderReportPath} className={styles.sample}>
            <FileText size={16} aria-hidden="true" /> View a sample report <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
      )}
    </>
  );
}
