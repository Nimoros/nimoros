import { Suspense } from "react";
import { ProjectHistory } from "@/components/workspace/Workspace";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Project history" };
async function ProjectContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectHistory id={id} />;
}

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <WorkspaceContent>
      <Suspense fallback={<p role="status">Opening project history…</p>}>
        <ProjectContent params={params} />
      </Suspense>
    </WorkspaceContent>
  );
}
