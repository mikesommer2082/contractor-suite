import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { getCustomer } from "@/server/customers";
import { listEstimates } from "@/server/estimates";
import { can } from "@/server/permissions";
import { NotFoundError } from "@/server/errors";
import { formatCents } from "@/lib/money";
import { STATUS_LABEL } from "@/lib/estimate";
import { CustomerForm } from "../customer-form";
import { deleteCustomerAction, newEstimateAction } from "../../estimate-actions";
import { ConfirmButton } from "@/components/confirm-button";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireContext();
  const id = Number((await params).id);
  const db = await getDb();
  let customer;
  try {
    customer = await getCustomer(db, ctx, id);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const ests = await listEstimates(db, ctx, { customerId: id });
  const edit = can(ctx.role, "data.edit");
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>{customer.name}</h1>
        {edit ? (
          <form action={newEstimateAction}>
            <input type="hidden" name="customerId" value={customer.id} />
            <button className="btn" type="submit">New estimate for {customer.name.split(" ")[0]}</button>
          </form>
        ) : null}
      </div>
      <CustomerForm
        canEdit={edit}
        customer={{ id: customer.id, name: customer.name, phone: customer.phone ?? "", cellPhone: customer.cellPhone ?? "", email: customer.email ?? "", address: customer.address ?? "", notes: customer.notes ?? "" }}
      />
      <div className="card" style={{ padding: 0 }}>
        <h2 style={{ padding: "16px 20px 0" }}>Estimates</h2>
        {ests.length === 0 ? <p className="note" style={{ padding: "0 20px 16px" }}>No estimates yet.</p> : (
          <table>
            <thead><tr><th>#</th><th>Job</th><th>Date</th><th>Status</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
            <tbody>
              {ests.map((e) => (
                <tr key={e.id}>
                  <td><Link href={`/app/estimates/${e.id}`}>{e.number}</Link></td>
                  <td>{e.jobName ?? ""}</td>
                  <td>{e.estimateDate}</td>
                  <td><span className="pill">{STATUS_LABEL[e.status]}</span></td>
                  <td style={{ textAlign: "right" }}>{formatCents(e.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="card">
        <h2>Invoices</h2>
        <p className="note" style={{ margin: 0 }}>Invoices for this customer will show here once billing is built.</p>
      </div>
      {edit ? (
        <form action={deleteCustomerAction}>
          <input type="hidden" name="id" value={customer.id} />
          <ConfirmButton className="btn danger small" message={`Delete ${customer.name}? Their estimates are kept.`}>Delete customer</ConfirmButton>
        </form>
      ) : null}
    </>
  );
}
