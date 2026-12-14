import Link from "next/link";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listInvoices } from "@/server/invoices";
import { can } from "@/server/permissions";
import { formatCents } from "@/lib/money";
import { INVOICE_STATUSES } from "@/db/schema";
import { INVOICE_STATUS_LABEL } from "@/lib/invoice";
import { newInvoiceAction } from "../invoice-actions";

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { ctx } = await requireContext();
  const { q = "", status = "" } = await searchParams;
  const list = await listInvoices(await getDb(), ctx, { search: q, status });
  const owed = list.filter((i) => i.status === "sent").reduce((a, i) => a + i.balance, 0);
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Invoices</h1>
        {can(ctx.role, "data.edit") ? (
          <form action={newInvoiceAction}><button className="btn" type="submit">New invoice</button></form>
        ) : null}
      </div>
      <p className="note" style={{ marginTop: -6 }}>
        Start a blank invoice here, or open an estimate and click Create invoice to copy its lines.
        {owed ? <> Outstanding on sent invoices: <strong>{formatCents(owed)}</strong>.</> : null}
      </p>
      <form className="card row" method="get" style={{ padding: 12 }}>
        <input name="q" defaultValue={q} placeholder="Search by customer, project or number" style={{ flex: "2 1 220px", width: "auto" }} />
        <select name="status" defaultValue={status} aria-label="Status" style={{ flex: "1 1 140px", width: "auto" }}>
          <option value="">All statuses</option>
          {INVOICE_STATUSES.map((s) => <option key={s} value={s}>{INVOICE_STATUS_LABEL[s]}</option>)}
        </select>
        <button className="btn secondary" type="submit">Filter</button>
      </form>
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        {list.length === 0 ? (
          <p className="note" style={{ padding: 20, margin: 0 }}>{q || status ? "No invoices match." : "No invoices yet."}</p>
        ) : (
          <table>
            <thead>
              <tr><th>#</th><th>Customer</th><th className="hide-sm">Project</th><th className="hide-sm">Due</th><th>Status</th><th style={{ textAlign: "right" }}>Total</th><th style={{ textAlign: "right" }}>Balance</th></tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id}>
                  <td><Link href={`/app/invoices/${i.id}`}>{i.number}</Link></td>
                  <td><Link href={`/app/invoices/${i.id}`}>{i.customerName ?? <span className="note">No customer</span>}</Link></td>
                  <td className="hide-sm">{i.projectName ?? ""}</td>
                  <td className="hide-sm">{i.dueDate ?? ""}</td>
                  <td><span className="pill">{INVOICE_STATUS_LABEL[i.status]}</span></td>
                  <td style={{ textAlign: "right" }}>{formatCents(i.total)}</td>
                  <td style={{ textAlign: "right" }}>{i.status === "void" ? "" : formatCents(i.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
