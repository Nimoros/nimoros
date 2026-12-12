import type { CiResult } from "./ci";

export interface GitHubBinding {
  id: string; installation: number; repositoryId: number; repository: string;
  scope: string; policyPath: string; enabled: boolean; failOnReview: boolean; failOnPartial: boolean;
}
export interface GitHubCheckRecord {
  id: string; bindingId: string; repository: string; number: number; head: string; base: string; createdAt: string;
  status: "queued" | "running" | "completed" | "superseded" | "failed"; outcome: CiResult["outcome"] | null;
  summary: string; checkUrl: string | null;
}
export interface GitHubIntegrationState {
  configured: boolean; installUrl: string | null; bindings: GitHubBinding[]; checks: GitHubCheckRecord[];
}
