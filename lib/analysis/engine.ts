import type { Report } from "../model";

export const inspectionEngine = "nimoros-static/4";

export function canonicalEngine(engine: string) {
  return engine.replace(/^flowmead-static\/(\d{1,3})$/, "nimoros-static/$1");
}

// Versions 1–4 shipped under the old name. Their hash inputs must stay stable
// so a rescan can find the same report, reviews and monitoring alerts.
export function engineHashKey(engine: string) {
  return engine.replace(/^nimoros-static\/([1-4])$/, "flowmead-static/$1");
}

function renameRules(report: Report, from: string, to: string) {
  return report.findings.map(finding => {
    const { ruleId, operation } = finding;
    if (ruleId !== from + operation && ruleId !== from + "pattern." + operation) return finding;
    return { ...finding, ruleId: to + ruleId.slice(from.length) };
  });
}

export function normalizeReportEngine(report: Report): Report {
  if (typeof report.engine !== "string") return report;
  const engine = canonicalEngine(report.engine);
  if (engine === report.engine) return report;
  return { ...report, engine, findings: renameRules(report, "flowmead.", "nimoros.") };
}

// Import IDs include the findings themselves, unlike native inspection IDs.
export function findingsForImportId(report: Report) {
  return engineHashKey(report.engine) === report.engine
    ? report.findings
    : renameRules(report, "nimoros.", "flowmead.");
}

export function readStoredReport(data: unknown) {
  return normalizeReportEngine(JSON.parse(String(data)) as Report);
}
