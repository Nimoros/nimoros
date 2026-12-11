import { SettingsPage } from "@/components/workspace/WorkspaceSettings";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Settings" };

export default function WorkspaceSettingsPage() {
  return <WorkspaceContent><SettingsPage /></WorkspaceContent>;
}
