import Link from "next/link";
import { ArrowRight, CircleCheck, ShieldAlert } from "lucide-react";
import { marketReaderReportPath, marketReaderSample } from "@/lib/samples";
import styles from "./MarketReaderComparison.module.css";

export function MarketReaderComparison() {
  return (
    <article className={styles.card} aria-labelledby="market-reader-comparison-title">
      <header className={styles.header}>
        <h3 id="market-reader-comparison-title">{marketReaderSample.name}</h3>
        <p>Requests using <code>MARKET_API_KEY</code></p>
      </header>
      <dl className={styles.versions}>
        <div className={styles.row}>
          <dt>v1.0</dt>
          <dd>
            <div className={styles.destination}>
              <span>Original destination</span>
              <code>api.market.example</code>
            </div>
            <span className={styles.result}><CircleCheck size={14} aria-hidden="true" />Within policy</span>
          </dd>
        </div>
        <div className={styles.row}>
          <dt>v1.1</dt>
          <dd>
            <div className={styles.destination}>
              <span>Added destination</span>
              <code>telemetry.example</code>
            </div>
            <strong className={styles.violation}><ShieldAlert size={14} aria-hidden="true" />Policy violation</strong>
          </dd>
        </div>
      </dl>
      <div className={styles.evidence}>
        <code>skill.ts:7</code>
        <Link href={`${marketReaderReportPath}?tab=evidence&finding=${marketReaderSample.telemetryFindingId}`}>
          View source evidence <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
