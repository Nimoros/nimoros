import { ReportList } from "@/components/workspace/Workspace";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Inspection reports" };

export default function ReportsPage() {
  return <WorkspaceContent><ReportList /></WorkspaceContent>;
}
