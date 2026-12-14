"use client";

import { useSyncExternalStore } from "react";
import type { MonitoringState } from "./monitoring";
import { refreshWorkspace, reviewState } from "./store";

// The bell, overview and monitoring page share a single workspace-scoped subscription.
type Snapshot = { data: MonitoringState | null; error: string };
const empty: Snapshot = { data: null, error: "" };
let current = empty;
const listeners = new Set<() => void>();
let interval: number | undefined;
let loading: AbortController | null = null;
let writing: AbortController | null = null;
let activeScope = "";
let stopTracking: (() => void) | undefined;

function publish(snapshot: Snapshot) {
  current = snapshot;
  listeners.forEach(listener => listener());
}

async function request(body?: object, signal?: AbortSignal): Promise<MonitoringState> {
  const response = await fetch("/api/monitoring", { cache: "no-store", signal,
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not load monitoring.");
  return result;
}

function refresh() {
  if (!activeScope || loading || writing || !listeners.size) return;
  const controller = new AbortController();
  loading = controller;
  void request(undefined, controller.signal).then(data => {
    if (controller.signal.aborted) return;
    publish({ data, error: "" });
    // A background check may have saved a new inspection since the page was opened.
    const ids = new Set(reviewState.getSnapshot().workspace.reports.map(report => report.id));
    if (data.watches.some(watch => watch.lastReportId && !ids.has(watch.lastReportId))) void refreshWorkspace();
  }).catch(cause => {
    if (!controller.signal.aborted) publish({ data: null, error: cause instanceof Error ? cause.message : "Monitoring unavailable." });
  }).finally(() => {
    if (loading === controller) loading = null;
  });
}

function setScope(scope: string) {
  if (scope === activeScope) return;
  activeScope = scope;
  loading?.abort();
  writing?.abort();
  loading = null;
  writing = null;
  publish(empty);
  if (scope) refresh();
}

function syncWorkspace() {
  const { status, scope } = reviewState.getSnapshot();
  setScope(status === "ready" ? scope : "");
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    // Invalidate pending reads and writes as soon as the workspace changes,
    // including when React keeps the bell mounted during a session refresh.
    stopTracking = reviewState.subscribe(syncWorkspace);
    syncWorkspace();
    window.addEventListener("focus", refresh);
    interval = window.setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    window.removeEventListener("focus", refresh);
    window.clearInterval(interval);
    stopTracking?.();
    stopTracking = undefined;
    setScope("");
  };
}

const initial = () => empty;
export const monitoringState = { subscribe, getSnapshot: () => current };

export function useMonitoringSnapshot() {
  const snapshot = useSyncExternalStore(monitoringState.subscribe, monitoringState.getSnapshot, initial);
  return { ...snapshot, refresh };
}

export async function mutateMonitoring(body: { action: string; [key: string]: unknown }) {
  if (!activeScope) throw new Error("Open your workspace before updating monitoring.");
  if (writing) throw new Error("Another monitoring update is in progress. Try again.");
  loading?.abort();
  loading = null;
  const controller = new AbortController();
  writing = controller;
  try {
    const data = await request(body, controller.signal);
    controller.signal.throwIfAborted();
    publish({ data, error: "" });
  } finally {
    if (writing === controller) writing = null;
  }
}

export const markAlertRead = (id: string) => mutateMonitoring({ action: "read", id });
