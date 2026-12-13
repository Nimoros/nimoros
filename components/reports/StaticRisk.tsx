import { ChevronDown } from "lucide-react";
import { riskWeights, staticRisk } from "@/lib/evaluation";
import type { Report } from "@/lib/model";
import styles from "./StaticRisk.module.css";

export function StaticRisk({ report }: { report: Report }) {
  const risk = staticRisk(report);
  if (!risk) return null;
  const { score, violations, reviews } = risk;
  return (
    <details className={styles.score}>
      <summary>
        <span>Static risk score <strong>{score} / 100</strong></span>
        <span>How it works <ChevronDown size={15} aria-hidden="true" /></span>
      </summary>
      <p>
        {violations} {violations === 1 ? "violation" : "violations"} × {riskWeights.violation} points
        {" + "}{reviews} {reviews === 1 ? "finding" : "findings"} requiring review × {riskWeights.review} points, capped at 100.
        {" "}Higher scores mean more findings need attention under this policy. A score of zero cannot certify safety.
      </p>
    </details>
  );
}
