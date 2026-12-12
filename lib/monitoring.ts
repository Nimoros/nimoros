export type WatchChannel = "branch" | "tag" | "release";
export type AlertKind = "credential-destination" | "expanded-access" | "dependency-change" | "policy-violation" | "integrity-drift" | "coverage-regression";
export interface Watch {
  id: string; repository: string; projectId: string; scope: string; ref: string; channel: WatchChannel;
  baselineId: string; policyVersion: number; cadenceMinutes: number; paused: boolean; generation: number;
  lastSuccessAt: string | null; lastRevision: string; lastReportId: string; nextCheckAt: string;
  error: string | null; failures: number; jobId: string | null; checking: boolean;
}
export interface MonitorAlert {
  id: string; watchId: string | null; reportId: string | null; baselineId: string | null; findingId: string | null;
  kind: AlertKind; title: string; createdAt: string; status: "unread" | "read" | "acknowledged" | "resolved" | "snoozed";
  snoozedUntil: string | null; change: "upstream" | "analysis" | "installed";
}
export interface MonitoringState { watches: Watch[]; alerts: MonitorAlert[] }
