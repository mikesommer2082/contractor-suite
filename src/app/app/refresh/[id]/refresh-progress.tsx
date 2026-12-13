"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { RETAILER_LABEL } from "@/lib/retailers";
import type { Retailer } from "@/db/schema";

type Job = {
  id: number;
  status: "running" | "done" | "failed";
  lookupCount: number;
  ok: number;
  failed: number;
  queued: number;
  runs: { retailer: Retailer; status: string; error: string | null }[];
};

const RUN_LABEL: Record<string, string> = { starting: "Starting", running: "Reading prices…", collected: "Done", failed: "Failed" };

export function RefreshProgress({ initial }: { initial: Job }) {
  const [job, setJob] = useState(initial);
  useEffect(() => {
    if (job.status !== "running") return;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/refresh/${job.id}`, { cache: "no-store" });
        if (res.ok) setJob(await res.json());
      } catch {
        // try again on the next tick
      }
    }, 5000);
    return () => clearTimeout(t);
  }, [job]);

  const done = job.ok + job.failed;
  const pct = job.lookupCount ? Math.round((done / job.lookupCount) * 100) : 100;
  return (
    <div className="card stack">
      <p>
        {job.status === "running" ? "Checking prices at your stores. Large refreshes can take a few minutes; you can leave this page and come back." : job.status === "done" ? "Refresh finished." : "Refresh failed."}
      </p>
      <div style={{ background: "var(--brand-soft)", borderRadius: 99, height: 10, overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, background: "var(--brand)", height: "100%", transition: "width .5s" }} />
      </div>
      <p className="note">{job.ok} prices updated · {job.failed} not found or failed (not billed) · {job.queued} waiting</p>
      <table>
        <tbody>
          {job.runs.map((r) => (
            <tr key={r.retailer}>
              <td>{RETAILER_LABEL[r.retailer]}</td>
              <td>{RUN_LABEL[r.status] ?? r.status}{r.error && r.status === "failed" ? <span className="note"> · {r.error}</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Link className="btn" href="/app/items">Back to pricing database</Link>
    </div>
  );
}
