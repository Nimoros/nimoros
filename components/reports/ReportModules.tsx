import { capabilityAssessments } from "@/lib/capabilities";
import { hasPartialCoverage } from "@/lib/evaluation";
import Link from "next/link";
import { Braces, Globe2, KeyRound, Route, Wallet } from "lucide-react";
import { operationLabels, type Finding, type Report } from "@/lib/model";
import { declarationStatus } from "@/lib/workspace";
import { ResultTag } from "./ReportPanels";
import { ReportTable, type ReportRow } from "./ReportTable";
import s from "./reports.module.css";

const web3 = new Set(["client_initialization", "wallet_access", "signature", "contract_read", "contract_write", "token_approval", "transaction"]);
const details = {
  access: { title: "Capabilities", Icon: Braces, empty: "No supported operations were observed in the analyzed source." },
  credentials: { title: "Credential references", Icon: KeyRound, empty: "No supported credential references were observed." },
  network: { title: "Network destinations", Icon: Globe2, empty: "No supported network requests were observed." },
  web3: { title: "Web3 security", Icon: Wallet, empty: "No supported wallet or chain operations were observed." },
} as const;

function findingHref(report: Report, finding: Finding) {
  return `/app/reports/${report.id}?tab=evidence&finding=${encodeURIComponent(finding.id)}`;
}

function EvidenceLink({ report, finding }: { report: Report; finding: Finding }) {
  return <Link href={findingHref(report, finding)} className={s.moduleLink}>{finding.file}:{finding.line}</Link>;
}

function DeclarationComparison({ report }: { report: Report }) {
  const items = capabilityAssessments(report, hasPartialCoverage(report));
  const commit = report.provenance === "repository" && /^[a-f0-9]{40}$/.test(report.revision ?? "") &&
    /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(report.source);
  const rows: ReportRow[] = items.map(item => ({
    id: item.key,
    cells: [item.label, <>{item.status}<small>{item.reason}</small></>,
      item.declarations.length ? item.declarations.map((statement, index) => {
        const label = statement.file + ":" + statement.line;
        return <div key={index}>{commit ? <a className={s.moduleLink} href={report.source + "/blob/" + report.revision + "/" +
          statement.file.split("/").map(encodeURIComponent).join("/") + "#L" + statement.line} target="_blank" rel="noreferrer">{label}</a> : label}</div>;
      }) : report.declarationFile ?? "Unknown",
      item.findings.length ? <details><summary>{item.findings.length} evidence {item.findings.length === 1 ? "item" : "items"}</summary>
        {item.findings.map(finding => <div key={finding.id}><EvidenceLink report={report} finding={finding}/>
          <small>{finding.confidence} · {finding.policyReference}</small></div>)}</details>
        : "No observation in evaluated scope"],
  }));
  return <section className={s.panel}>
    <div className={s.panelHead}><h2>Declared vs. detected</h2></div>
    {rows.length ? <ReportTable label="Declared vs. detected capabilities" headings={["Capability", "Assessment", "Declaration", "Evidence and policy"]} rows={rows}/>
      : <p className={s.panelDescription}>Unknown. No comparable declarations or observations were recorded.</p>}
    {report.authorStatements?.filter(item => item.toolPreapproval).map(item =>
      <p key={item.file + item.line} className={s.panelDescription}>Tool pre-approval · {item.toolPreapproval?.join(", ") || "None"} · {item.file}:{item.line}</p>)}
  </section>;
}

export function ReportModule({ report, mode }: { report: Report; mode: keyof typeof details }) {
  const { title, Icon, empty } = details[mode];
  const rows = report.findings.filter(item => mode === "access" || (mode === "credentials" && item.credential) ||
    (mode === "network" && item.operation === "external_api") || (mode === "web3" && web3.has(item.operation)));
  const references = mode === "credentials" ? (report.credentialReferences ?? []).filter(ref =>
    !rows.some(finding => finding.credentialSource?.file === ref.file && finding.credentialSource.line === ref.line && finding.credential === ref.reference)) : [];
  const headings = mode === "credentials" ? ["Reference", "Read location", "Observed use", "Policy", "Evidence"]
    : mode === "network" ? ["Method", "Origin and path", "Reference", "Policy", "Evidence"]
      : ["Capability", "Detected call", "Declaration", "Policy", "Evidence"];
  const tableRows: ReportRow[] = rows.map(item => {
    const policy = <ResultTag status={item.status}/>;
    const evidence = <EvidenceLink report={report} finding={item}/>;
    if (mode === "credentials") return { id: item.id, cells: [
      <code key="reference">{item.credential}</code>,
      item.credentialSource ? `${item.credentialSource.provider} · ${item.credentialSource.file}:${item.credentialSource.line}` : "Source reference",
      <>{item.destination ?? "Unknown destination"}<small>{[item.method, item.placement, item.headerName].filter(Boolean).join(" · ")}</small></>,
      policy, evidence,
    ] };
    if (mode === "network") return { id: item.id, cells: [
      <code key="method">{item.method ?? item.endpoint?.method ?? "Unknown"}</code>,
      <>{item.destination ?? "Unknown destination"}<small>{item.endpoint?.path}</small></>,
      item.credential ?? "—", policy, evidence,
    ] };
    return { id: item.id, cells: [operationLabels[item.operation], <code key="api">{item.api ?? operationLabels[item.operation]}</code>,
      declarationStatus(report, item.operation), policy, evidence] };
  });
  for (const ref of references) {
    tableRows.push({ id: JSON.stringify([ref.reference, ref.file, ref.line]), cells: [<code key="reference">{ref.reference}</code>,
      `${ref.provider} · ${ref.file}:${ref.line}`, "Environment read recorded"] });
  }
  return <>{mode === "access" && <DeclarationComparison report={report}/>}<section className={s.panel}>
    <div className={s.panelHead}><div><span className={s.kicker}><Icon size={14}/>Static observations</span><h2>{title}</h2></div></div>
    {mode === "access" && report.declaration && <p className={s.panelDescription}>Declared by the author {report.declaration.map(item => operationLabels[item]).join(", ") || "None"}
      {report.declarationFile && <small> · {report.declarationFile}</small>}</p>}
    {tableRows.length ? <ReportTable label={title} headings={headings} rows={tableRows}/>
      : <div className={s.empty}><Route size={22}/><p>{empty}</p></div>}
  </section></>;
}
