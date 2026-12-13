import Link from "next/link";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listCustomers } from "@/server/customers";
import { can } from "@/server/permissions";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { ctx } = await requireContext();
  const { q = "" } = await searchParams;
  const list = await listCustomers(await getDb(), ctx, q);
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Customers</h1>
        {can(ctx.role, "data.edit") ? (
          <div className="row">
            <Link className="btn" href="/app/customers/new">Add customer</Link>
            <Link className="btn secondary" href="/app/customers/import">Import</Link>
          </div>
        ) : null}
      </div>
      <form className="card row" method="get" style={{ padding: 12 }}>
        <input name="q" defaultValue={q} placeholder="Search by name, phone, email or address" style={{ flex: "1 1 240px", width: "auto" }} />
        <button className="btn secondary" type="submit">Search</button>
      </form>
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        {list.length === 0 ? (
          <p className="note" style={{ padding: 20, margin: 0 }}>{q ? "No customers match." : "No customers yet. They're also added when you type a new name on an estimate."}</p>
        ) : (
          <table>
            <thead><tr><th>Name</th><th>Phone</th><th className="hide-sm">Email</th><th className="hide-sm">Address</th></tr></thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id}>
                  <td><Link href={`/app/customers/${c.id}`}>{c.name}</Link></td>
                  <td>{c.cellPhone || c.phone || ""}</td>
                  <td className="hide-sm">{c.email ?? ""}</td>
                  <td className="hide-sm">{c.address ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
