import { Suspense } from "react";
import type { Metadata } from "next";
import { ComparisonDetail } from "@/components/reports/VersionComparison";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

export const metadata: Metadata = { title: "Version comparison" };

async function ComparisonPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ComparisonDetail id={id} />;
}

export default function ComparisonPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <WorkspaceContent>
      <Suspense fallback={<p role="status">Opening comparison…</p>}>
        <ComparisonPageContent params={params} />
      </Suspense>
    </WorkspaceContent>
  );
}
