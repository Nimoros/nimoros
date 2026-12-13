"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { reviewService, reviewState } from "./store";
import { sampleCatalog } from "./samples";
import { initialPolicy } from "./workspace";
import type { Report } from "./model";
import { isSummary } from "./workspace-index";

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
  const item = useReport(id);
  const { scope } = useWorkspace();
  const sample = sampleCatalog.find(entry => id === entry.reportId || (entry.id === "market-reader" && id === "sample-market-reader-v1"));
  const [retry, setRetry] = useState(0);
  const [detail, setDetail] = useState<{ key: string; report?: Report; error?: string }>();
  const project = sample?.id;
  const key = JSON.stringify([scope, id, item?.createdAt, retry]);
  const needsDetail = Boolean(item && isSummary(item));
  const pendingSample = !item && project;
  useEffect(() => {
    if (!pendingSample && !needsDetail) return;
    const controller = new AbortController();
    const task = pendingSample
      ? reviewService.loadSamples(pendingSample).then(() => undefined)
      : reviewService.getReport(id, controller.signal);
    void task.then(report => {
      if (report && !controller.signal.aborted) setDetail({ key, report });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setDetail({ key, error: cause instanceof Error ? cause.message : "Could not load this report." });
    });
    return () => controller.abort();
  }, [id, key, pendingSample, needsDetail]);
  const loaded = detail?.key === key ? detail : undefined;
  const report = needsDetail ? loaded?.report : item;
  const error = loaded?.error ?? "";
  return { report, loading: Boolean((pendingSample || needsDetail) && !report && !error),
    error, retry: () => setRetry(value => value + 1) };
}
export function useProjectPolicy(projectId: string) { return useWorkspace().workspace.policies[projectId] ?? initialPolicy; }
export function useDecision(reportId: string, findingId?: string) {
  const { workspace, localDecisions, localFindingDecisions } = useWorkspace();
  return findingId ? workspace.findingDecisions[reportId]?.[findingId] ?? localFindingDecisions[reportId]?.[findingId] ?? null
    : workspace.decisions[reportId] ?? localDecisions[reportId] ?? null;
}
