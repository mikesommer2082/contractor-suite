import Link from "next/link";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listAssemblies } from "@/server/assemblies";
import { can } from "@/server/permissions";
import { formatCents, formatHours } from "@/lib/money";

export default async function AssembliesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { ctx } = await requireContext();
  const { q = "" } = await searchParams;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = (await listAssemblies(await getDb(), ctx)).filter((a) => words.every((w) => a.name.toLowerCase().includes(w)));
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Assemblies</h1>
        {can(ctx.role, "data.edit") ? <Link className="btn" href="/app/assemblies/new">New assembly</Link> : null}
      </div>
      <p className="note" style={{ marginTop: -6 }}>
        An assembly is a group of items with quantities, like &quot;Interior wall, per foot&quot; or &quot;Toilet install&quot;. Add it to an estimate in one step
        instead of item by item. Prices come from your pricing database, so they stay current.
      </p>
      <form className="card row" method="get" style={{ padding: 12 }}>
        <input name="q" defaultValue={q} placeholder="Search assemblies" style={{ flex: "1 1 220px", width: "auto" }} />
        <button className="btn secondary" type="submit">Search</button>
      </form>
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        {list.length === 0 ? (
          <p className="note" style={{ padding: 20, margin: 0 }}>{q ? "No assemblies match." : "No assemblies yet. Click New assembly to make one."}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Assembly</th><th className="hide-sm" style={{ textAlign: "right" }}>Items</th><th style={{ textAlign: "right" }}>Materials</th>
                <th className="hide-sm" style={{ textAlign: "right" }}>Labor</th><th style={{ textAlign: "right" }}>Total per unit</th>
              </tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id}>
                  <td>
                    <Link href={`/app/assemblies/${a.id}`}>{a.name}</Link>
                    <div className="note">per {a.unit}{a.price.unpriced ? ` · ${a.price.unpriced} item${a.price.unpriced === 1 ? "" : "s"} not priced yet` : ""}</div>
                  </td>
                  <td className="hide-sm" style={{ textAlign: "right" }}>{a.components.length}</td>
                  <td style={{ textAlign: "right" }}>{formatCents(a.price.materialCents)}</td>
                  <td className="hide-sm" style={{ textAlign: "right" }}>
                    {formatCents(a.price.laborCents)}
                    {a.price.laborHoursX10000 !== null ? <div className="note" style={{ fontSize: ".75rem" }}>+ {formatHours(a.price.laborHoursX10000)}</div> : null}
                  </td>
                  <td style={{ textAlign: "right", fontWeight: 700 }}>{formatCents(a.price.materialCents + a.price.laborCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
