import { Suspense } from "react";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";
import Analyst from "@/components/workspace/Analyst";

export const metadata = { title: "Security analyst" };
export default function AnalystPage() {
  return <WorkspaceContent><Suspense fallback={<p role="status">Loading analyst…</p>}><Analyst /></Suspense></WorkspaceContent>;
}
