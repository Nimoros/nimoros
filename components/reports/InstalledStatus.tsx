"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { InventoryState, Integrity } from "@/lib/installed/inventory";
import type { Report } from "@/lib/model";

const labels = { matches: "Matches approval", modified: "Modified", missing: "Missing", unverified: "Unverified" };

export function InstalledStatus({ report }: { report: Report }) {
  const [observations, setObservations] = useState<{ status: Integrity; at: string }[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (report.provenance !== "repository" || !report.manifestDigest) return;
    const controller = new AbortController();
    async function read() {
      const response = await fetch("/api/installed", { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error();
      const data: InventoryState = await response.json();
      const active = new Set(data.devices.filter(device => !device.revokedAt).map(device => device.id));
      setObservations(data.observations.filter(item => active.has(item.deviceId)).flatMap(item =>
        item.inventory.skills.filter(skill => skill.reportId === report.id).map(skill => ({
          status: skill.integrity === "matches" && skill.digest !== report.manifestDigest ? "unverified" : skill.integrity,
          at: skill.observedAt,
        }))));
    }
    read().catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [report.id, report.manifestDigest, report.provenance]);
  if (error) return <><strong>Unknown</strong><small>Device observations could not be loaded.</small></>;
  if (!observations.length) return <><strong>Unverified</strong><small><Link href="/app/installed">View local observations</Link></small></>;
  return <>{observations.map((item, index) => <small key={index}><strong>{labels[item.status]}</strong>{" · "}
    <time dateTime={item.at}>{new Date(item.at).toLocaleString("en")}</time></small>)}</>;
}
