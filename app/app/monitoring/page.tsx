import { Suspense } from "react";
import Monitoring from "@/components/workspace/Monitoring";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Monitoring" };
export default function MonitoringPage() {
  return <WorkspaceContent><Suspense fallback={<p role="status">Loading monitoring…</p>}><Monitoring view="monitoring" /></Suspense></WorkspaceContent>;
}
