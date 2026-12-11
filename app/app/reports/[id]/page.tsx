import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportDetail } from "@/components/reports/ReportDetail";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata: Metadata = { title: "Inspection report" };

async function ReportPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReportDetail id={id} />;
}

export default function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <WorkspaceContent>
      <Suspense fallback={<p role="status">Opening report…</p>}>
        <ReportPageContent params={params} />
      </Suspense>
    </WorkspaceContent>
  );
}
