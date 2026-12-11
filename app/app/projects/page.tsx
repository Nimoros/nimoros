import { ProjectList } from "@/components/workspace/Workspace";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Projects" };

export default function ProjectsPage() {
  return <WorkspaceContent><ProjectList /></WorkspaceContent>;
}
