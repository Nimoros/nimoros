import { operationLabels, type Finding, type Report } from "./model";

export const graphColumns = ["Skill", "Source file", "Environment", "Credential", "Operation", "Destination", "Endpoint", "Policy"] as const;
export type GraphKind = (typeof graphColumns)[number];

export interface GraphNode {
  id: string;
  kind: GraphKind;
  label: string;
  findings: string[];
  tone: "identified" | "unresolved" | "match" | "review" | "violation" | "unconfigured";
}
export interface GraphEdge { id: string; from: string; to: string; findings: string[] }

export function graphOperation(finding: Pick<Finding, "operation" | "api">) {
  return finding.api ?? operationLabels[finding.operation];
}

export function graphDestination(finding: Pick<Finding, "operation" | "destination">) {
  return finding.operation === "external_api" ? finding.destination ?? "Unknown destination" : undefined;
}

export function buildAccessGraph(report: Report, findings: Finding[], expanded: boolean) {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  for (const finding of findings) {
    const path: string[] = [];
    function add(kind: GraphKind, label: string, tone: GraphNode["tone"] = "identified", context = "") {
      const id = JSON.stringify([kind, label, context]);
      const node = nodes.get(id) ?? { id, kind, label, tone, findings: [] };
      node.findings.push(finding.id);
      nodes.set(id, node);
      path.push(id);
    }
    add("Skill", report.name);
    add("Source file", finding.credentialSource?.file ?? finding.file);
    if (expanded && finding.credentialSource && finding.credential) {
      add("Environment", finding.credentialSource.provider + " · " + finding.credentialSource.reference, "identified", finding.credentialSource.file);
    }
    if (finding.credential) add("Credential", finding.credential);
    add("Operation", graphOperation(finding), "identified", finding.operation);
    const destination = graphDestination(finding);
    if (destination) {
      add("Destination", destination, finding.destination ? "identified" : "unresolved");
    }
    if (expanded && finding.endpoint && finding.destination) {
      add("Endpoint", finding.endpoint.method + " " + finding.endpoint.path, "identified", finding.destination);
    }
    if (report.policy) add("Policy", finding.status === "match" ? "Within policy" : finding.status === "violation" ? "Policy violation" : "Review required", finding.status);
    for (let index = 1; index < path.length; index++) {
      const from = path[index - 1], to = path[index];
      const id = JSON.stringify([from, to]);
      const edge = edges.get(id) ?? { id, from, to, findings: [] };
      edge.findings.push(finding.id);
      edges.set(id, edge);
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}
