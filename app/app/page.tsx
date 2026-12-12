import Overview from "@/components/workspace/Overview";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Workspace overview" };

export default function WorkspaceOverviewPage() {
  return <WorkspaceContent><Overview /></WorkspaceContent>;
}
