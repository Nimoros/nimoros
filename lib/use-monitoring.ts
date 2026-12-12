"use client";

import { useSyncExternalStore } from "react";
import type { MonitoringState } from "./monitoring";
import { refreshWorkspace, reviewState } from "./store";
import { useWorkspace } from "./use-review";

// The bell, overview and monitoring page share a single workspace-scoped subscription.
type Snapshot = { data: MonitoringState | null; error: string };
const empty: Snapshot = { data: null, error: "" };
let current = empty;
const listeners = new Set<() => void>();
let interval: number | undefined;
let loading: AbortController | null = null;
let writing = false;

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
  if (loading || writing || !listeners.size) return;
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

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    refresh();
    window.addEventListener("focus", refresh);
    interval = window.setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    window.removeEventListener("focus", refresh);
    window.clearInterval(interval);
    loading?.abort();
    loading = null;
    current = empty;
  };
}

const noSubscription = () => () => {};
const initial = () => empty;
const getSnapshot = () => current;

export function useMonitoringSnapshot() {
  // Wait for the workspace request to establish its HTTP-only session cookie.
  const ready = useWorkspace().status === "ready";
  const snapshot = useSyncExternalStore(ready ? subscribe : noSubscription, ready ? getSnapshot : initial, initial);
  return { ...snapshot, refresh };
}

export async function mutateMonitoring(body: { action: string; [key: string]: unknown }) {
  if (writing) throw new Error("Another monitoring update is in progress. Try again.");
  loading?.abort();
  loading = null;
  writing = true;
  try {
    const data = await request(body);
    if (listeners.size) publish({ data, error: "" });
  } finally {
    writing = false;
  }
}

export const markAlertRead = (id: string) => mutateMonitoring({ action: "read", id });
