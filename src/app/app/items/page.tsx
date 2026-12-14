import Link from "next/link";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listItems } from "@/server/items";
import { listCategories } from "@/server/categories";
import { can } from "@/server/permissions";
import { ItemsTable } from "./items-table";
import { PricingViews } from "@/components/pricing-views";

export default async function ItemsPage({ searchParams }: { searchParams: Promise<{ q?: string; cat?: string }> }) {
  const { ctx } = await requireContext();
  const { q = "", cat = "" } = await searchParams;
  const db = await getDb();
  const categoryId = cat === "none" ? "none" : cat ? Number(cat) : undefined;
  const [list, cats] = await Promise.all([listItems(db, ctx, { search: q, categoryId }), listCategories(db, ctx)]);
  const edit = can(ctx.role, "data.edit");
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <div className="row" style={{ gap: 16 }}>
          <h1 style={{ margin: 0 }}>Pricing database</h1>
          <PricingViews current="list" />
        </div>
        <div className="row">
          {edit ? <Link className="btn" href="/app/items/new">Add item</Link> : null}
          {edit ? <Link className="btn secondary" href="/app/items/import">Import</Link> : null}
          <a className="btn secondary" href="/api/items/export">Export CSV</a>
        </div>
      </div>
      <form className="card row" method="get" style={{ padding: 12 }}>
        <input name="q" defaultValue={q} placeholder="Search by name or SKU" style={{ flex: "2 1 200px", width: "auto" }} />
        <select name="cat" defaultValue={cat} style={{ flex: "1 1 160px", width: "auto" }} aria-label="Category">
          <option value="">All categories</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.depth ? "\u00a0\u00a0\u00a0" : ""}{c.depth ? c.name : c.label}</option>)}
          <option value="none">No category</option>
        </select>
        <button className="btn secondary" type="submit">Filter</button>
      </form>
      <ItemsTable
        items={list.map((i) => ({
          id: i.id,
          name: i.name,
          unit: i.unit,
          categoryName: i.categoryName,
          costCents: i.priced.costCents,
          costFrom: i.priced.costFrom,
          markupBp: i.priced.markupBp,
          sellCents: i.priced.sellCents,
          laborCents: i.priced.laborCents,
          laborHoursX10000: i.priced.laborHoursX10000,
          totalCents: i.priced.totalCents,
          manufacturer: i.manufacturer,
          modelNumber: i.modelNumber,
          links: i.links.map((l) => ({ retailer: l.retailer, priceCents: l.priceCents, unitPriceCents: l.unitPriceCents, packQtyX1000: l.packQtyX1000, sku: l.sku, pricedAt: l.pricedAt ? l.pricedAt.toISOString() : null, lastError: l.lastError, url: l.url })),
        }))}
        categories={cats.map((c) => ({ id: c.id, name: c.label }))}
        canEdit={edit}
        filtered={Boolean(q || cat)}
      />
    </>
  );
}
