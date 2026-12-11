"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { reviewService, reviewState } from "./store";
import { sampleCatalog } from "./samples";
import { initialPolicy } from "./workspace";

export function useWorkspace() {
  return useSyncExternalStore(reviewState.subscribe, reviewState.getSnapshot, reviewState.getServerSnapshot);
}
export function useProjects() { return useWorkspace().workspace.projects; }
export function useProject(id: string) { return useProjects().find((project) => project.id === id); }
export function useReports() {
  const { temporary, workspace } = useWorkspace();
  return [...workspace.reports, ...temporary];
}
export function useReport(id: string) { return useReports().find(report => report.id === id); }
export function useReportResource(id: string) {
  const report = useReport(id);
  const sample = sampleCatalog.find(item => id === item.reportId || (item.id === "market-reader" && id === "sample-market-reader-v1"));
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const project = sample?.id;
  useEffect(() => {
    if (!project || report) return;
    let subscribed = true;
    void reviewService.loadSamples(project).catch((error: unknown) => {
      if (subscribed) setError(error instanceof Error ? error.message : "Sample inspection failed.");
    });
    return () => { subscribed = false; };
  }, [project, report, retry]);
  return { report, loading: Boolean(project && !report && !error), error, retry: () => { setError(""); setRetry(value => value + 1); } };
}
export function useProjectPolicy(projectId: string) { return useWorkspace().workspace.policies[projectId] ?? initialPolicy; }
export function useDecision(reportId: string, findingId?: string) {
  const { workspace, localDecisions, localFindingDecisions } = useWorkspace();
  return findingId ? workspace.findingDecisions[reportId]?.[findingId] ?? localFindingDecisions[reportId]?.[findingId] ?? null
    : workspace.decisions[reportId] ?? localDecisions[reportId] ?? null;
}
