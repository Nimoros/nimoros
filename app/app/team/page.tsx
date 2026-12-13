import WorkspaceContent from "@/components/workspace/WorkspaceContent";
import { TeamAccessPage } from "@/components/workspace/TeamAccessPage";

export const metadata = { title: "Team access" };

export default function TeamPage() {
  return <WorkspaceContent><TeamAccessPage /></WorkspaceContent>;
}
