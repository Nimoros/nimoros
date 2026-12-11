import { ActivityPage } from "@/components/workspace/WorkspaceSettings";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Activity" };

export default function WorkspaceActivityPage() {
  return <WorkspaceContent><ActivityPage /></WorkspaceContent>;
}
