import WorkspaceContent from "@/components/workspace/WorkspaceContent";
import NotificationSettingsPanel from "@/components/workspace/NotificationSettings";
import GitHubAppSettings from "@/components/workspace/GitHubAppSettings";
import { PageHead } from "@/components/workspace/WorkspaceUI";

export const metadata = { title: "Integrations" };
export default function IntegrationsPage() {
  return <WorkspaceContent><PageHead title="Integrations" description="Manage the services connected to this workspace."/><GitHubAppSettings/><NotificationSettingsPanel/></WorkspaceContent>;
}
