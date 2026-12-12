import { Suspense } from "react";
import InstalledSkills from "@/components/workspace/InstalledSkills";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Installed skills" };
export default function InstalledPage() {
  return <WorkspaceContent><Suspense fallback={<p role="status">Loading inventory…</p>}><InstalledSkills /></Suspense></WorkspaceContent>;
}
