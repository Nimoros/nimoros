"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function RetrySnapshotSearch() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <button type="button" className="xp-button" disabled={pending}
    onClick={() => startTransition(() => router.refresh())}>
    {pending ? "Retrying…" : "Try again"}
  </button>;
}
