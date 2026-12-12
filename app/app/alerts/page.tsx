import Monitoring from "@/components/workspace/Monitoring";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Alerts" };
export default function AlertsPage() {
  return <WorkspaceContent><Monitoring view="alerts" /></WorkspaceContent>;
}
