import { Suspense } from "react";
import Inspect from "@/components/workspace/Inspect";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";
import { PageHead } from "@/components/workspace/WorkspaceUI";

export const metadata = { title: "Inspect a skill" };

export default function InspectPage() {
  return (
    <>
      <PageHead title="Inspect a skill" description="Choose source code, a saved report, or a sample inspection." />
      <WorkspaceContent>
        <Suspense fallback={<p role="status">Opening inspection…</p>}>
          <Inspect />
        </Suspense>
      </WorkspaceContent>
    </>
  );
}
