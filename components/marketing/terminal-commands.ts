import { compareReports } from "@/lib/evaluation";
import { dynamicConnector, marketV1, marketV11, reports, transactionHelper } from "@/lib/fixtures";
import type { Comparison, Finding, Report } from "@/lib/model";

export const samples = [marketV11, transactionHelper, dynamicConnector];

export const commandGuide = [
  { name: "inspect", maxArgs: 2, usage: "inspect [skill] [version]", description: "Read a sample report." },
  { name: "trace", maxArgs: 1, usage: "trace [credential]", description: "List credential destinations." },
  { name: "compare", maxArgs: 2, usage: "compare [base target]", description: "Compare Market Reader versions." },
  { name: "evidence", maxArgs: 1, usage: "evidence [finding-id]", description: "Read the source behind a finding." },
  { name: "samples", maxArgs: 0, usage: "samples", description: "List available skill snapshots." },
  { name: "help", maxArgs: 0, usage: "help", description: "Show this command reference." },
  { name: "clear", maxArgs: 0, usage: "clear", description: "Clear the terminal output." },
] as const;

export type TerminalResult =
  | { kind: "inspect"; report: Report }
  | { kind: "trace"; report: Report; findings: Finding[] }
  | { kind: "compare"; before: Report; after: Report; diff: Comparison }
  | { kind: "evidence"; report: Report; finding: Finding }
  | { kind: "help" | "samples" | "clear" }
  | { kind: "error"; message: string };

export function defaultFinding(report: Report): Finding | undefined {
  return report.findings.find(finding => finding.status === "violation")
    ?? report.findings.find(finding => finding.status === "review")
    ?? report.findings[0];
}

export function findingTarget(finding: Finding) {
  if (finding.destination) return new URL(finding.destination).host;
  return finding.operation === "external_api" ? "Unknown destination" : finding.operation;
}

function error(message: string): TerminalResult {
  return { kind: "error", message };
}

export function evaluateCommand(text: string, current: Report, selected: Finding | undefined): TerminalResult {
  const [command, ...args] = text.toLowerCase().split(/\s+/);
  const [first, second] = args;
  const guide = commandGuide.find(entry => entry.name === command);
  if (!guide) return error(`Unknown command “${command}”. Type help to see available commands.`);
  if (args.length > guide.maxArgs) return error(`Usage: ${guide.usage}`);

  switch (guide.name) {
    case "inspect": {
      if (!first) return { kind: "inspect", report: current };
      const report = reports.find(item => item.projectId === first && (!second || item.version.toLowerCase() === second));
      return report ? { kind: "inspect", report } : error("Sample snapshot unavailable. Type samples to see the skill names and versions.");
    }
    case "trace": {
      const findings = current.findings.filter(finding => {
        const reference = finding.credential?.toLowerCase();
        return reference && (!first || reference === first);
      });
      return { kind: "trace", report: current, findings };
    }
    case "compare": {
      const snapshots = [marketV1, marketV11];
      const before = first ? snapshots.find(item => item.version === first) : marketV1;
      const after = first ? snapshots.find(item => item.version === second) : marketV11;
      if (!before || !after || before === after) return error("Choose two different Market Reader snapshots. Try compare v1.0 v1.1.");
      return { kind: "compare", before, after, diff: compareReports(before, after) };
    }
    case "evidence": {
      const finding = first ? current.findings.find(item => item.id === first) : selected;
      return finding ? { kind: "evidence", report: current, finding } : error("Finding unavailable in this snapshot. Run inspect to see its findings.");
    }
    case "samples":
    case "help":
    case "clear":
      return { kind: guide.name };
  }
}
