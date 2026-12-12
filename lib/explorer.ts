import type { PublicProjection } from "./public-projection";
export type PublicSnapshot = PublicProjection & { id: string; publishedAt: string };
export const explorerFilterKeys = ["q", "repository", "permission", "credential", "domain", "severity", "since", "coverage", "page"] as const;
export type ExplorerFilters = Partial<Record<typeof explorerFilterKeys[number], string>>;
export interface ExplorerResults { snapshots: PublicSnapshot[]; total: number; page: number; pageSize: number }
