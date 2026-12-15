"use client";

import { Fragment, type ReactNode } from "react";
import { refreshWorkspace } from "@/lib/store";
import { useWorkspace } from "@/lib/use-review";

export default function WorkspaceContent({ children }: { children: ReactNode }) {
  const { scope, status, error } = useWorkspace();
  if (status === "loading") return <div className="ws-loading" role="status">
    <span className="ws-sr">Loading workspace…</span>
    <div aria-hidden="true" /><div aria-hidden="true" /><div aria-hidden="true" />
  </div>;
  if (status === "error") return (
    <div className="ws-empty ws-panel" role="alert">
      <h2>Workspace unavailable</h2>
      <p>{error}</p>
      <button className="ws-button ws-primary" type="button" onClick={() => void refreshWorkspace()}>Try again</button>
    </div>
  );
  return <Fragment key={scope}>{children}</Fragment>;
}
