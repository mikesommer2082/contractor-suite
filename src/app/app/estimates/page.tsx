import Link from "next/link";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listEstimates } from "@/server/estimates";
import { can } from "@/server/permissions";
import { formatCents } from "@/lib/money";
import { ESTIMATE_STATUSES } from "@/db/schema";
import { newEstimateAction } from "../estimate-actions";
import { STATUS_LABEL } from "@/lib/estimate";


export default async function EstimatesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { ctx } = await requireContext();
  const { q = "", status = "" } = await searchParams;
  const list = await listEstimates(await getDb(), ctx, { search: q, status });
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Estimates</h1>
        {can(ctx.role, "data.edit") ? (
          <form action={newEstimateAction}><button className="btn" type="submit">New estimate</button></form>
        ) : null}
      </div>
      <form className="card row" method="get" style={{ padding: 12 }}>
        <input name="q" defaultValue={q} placeholder="Search by customer, job or number" style={{ flex: "2 1 220px", width: "auto" }} />
        <select name="status" defaultValue={status} aria-label="Status" style={{ flex: "1 1 140px", width: "auto" }}>
          <option value="">All statuses</option>
          {ESTIMATE_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <button className="btn secondary" type="submit">Filter</button>
      </form>
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        {list.length === 0 ? (
          <p className="note" style={{ padding: 20, margin: 0 }}>{q || status ? "No estimates match." : "No estimates yet. Click New estimate to start one."}</p>
        ) : (
          <table>
            <thead><tr><th>#</th><th>Customer</th><th className="hide-sm">Job</th><th className="hide-sm">Date</th><th>Status</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id}>
                  <td><Link href={`/app/estimates/${e.id}`}>{e.number}</Link></td>
                  <td><Link href={`/app/estimates/${e.id}`}>{e.customerName ?? <span className="note">No customer</span>}</Link></td>
                  <td className="hide-sm">{e.jobName ?? ""}</td>
                  <td className="hide-sm">{e.estimateDate}</td>
                  <td><span className="pill">{STATUS_LABEL[e.status]}</span></td>
                  <td style={{ textAlign: "right" }}>{formatCents(e.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
