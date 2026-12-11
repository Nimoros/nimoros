import { Suspense } from "react";
import PolicyEditor from "@/components/workspace/PolicyEditor";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata = { title: "Project policy" };
async function ProjectContent({ params }: { params: Promise<{id: string}> }) {
  const { id } = await params;
  return <PolicyEditor id={id} />;
}

export default function PolicyPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <WorkspaceContent>
      <Suspense fallback={<p role="status">Opening project policy…</p>}>
        <ProjectContent params={params} />
      </Suspense>
    </WorkspaceContent>
  );
}
