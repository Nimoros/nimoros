import WorkspaceContent from "@/components/workspace/WorkspaceContent";
import NotificationSettingsPanel from "@/components/workspace/NotificationSettings";
import GitHubAppSettings from "@/components/workspace/GitHubAppSettings";
import { PageHead } from "@/components/workspace/WorkspaceUI";
import styles from "@/components/workspace/NotificationSettings.module.css";

export const metadata = { title: "Integrations" };
export default function IntegrationsPage() {
  return (
    <WorkspaceContent>
      <PageHead title="Integrations" description="Manage the services connected to this workspace."/>
      <div className={styles.stack}>
        <GitHubAppSettings/>
        <NotificationSettingsPanel/>
      </div>
    </WorkspaceContent>
  );
}
