import type { PublicProjection } from "./public-projection";
export type PublicSnapshot = PublicProjection & { id: string; publishedAt: string };
export interface ExplorerFilters {
  q?: string; repository?: string; permission?: string; credential?: string; domain?: string;
  severity?: string; since?: string; coverage?: string; page?: string;
}
export interface ExplorerResults { snapshots: PublicSnapshot[]; total: number; page: number; pageSize: number }
