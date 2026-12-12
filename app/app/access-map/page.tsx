import WorkspaceAccessMap from "@/components/workspace/WorkspaceAccessMap";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Workspace access map" };
export default function AccessMapPage() {
  return <WorkspaceContent><WorkspaceAccessMap /></WorkspaceContent>;
}
