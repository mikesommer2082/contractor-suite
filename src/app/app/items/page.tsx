import Link from "next/link";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listItems } from "@/server/items";
import { listCategories } from "@/server/categories";
import { shownRetailers } from "@/server/stores";
import { can } from "@/server/permissions";
import { ItemsTable } from "./items-table";
import { PricingViews } from "@/components/pricing-views";
import { asSearchField, asSortField, matchesSearch, sortItems, SEARCH_FIELDS, SEARCH_FIELD_LABEL, SORT_FIELDS, SORT_FIELD_LABEL } from "@/lib/item-search";

export default async function ItemsPage({ searchParams }: { searchParams: Promise<{ q?: string; cat?: string; in?: string; sort?: string }> }) {
  const { ctx } = await requireContext();
  const { q = "", cat = "", in: inRaw = "", sort: sortRaw = "" } = await searchParams;
  const field = asSearchField(inRaw);
  // Blank sort = grouped by category (the usual price list).
  const sort = sortRaw ? asSortField(sortRaw) : null;
  const db = await getDb();
  const categoryId = cat === "none" ? "none" : cat ? Number(cat) : undefined;
  const [all, cats, stores] = await Promise.all([listItems(db, ctx, { categoryId }), listCategories(db, ctx), shownRetailers(db, ctx)]);
  const searchable = (i: (typeof all)[number]) => ({ ...i, skus: [...i.links.map((l) => l.sku), ...i.links.map((l) => l.productId)].filter(Boolean).join(" ") });
  const matched = all.filter((i) => matchesSearch(searchable(i), q, field));
  const list = sort ? sortItems(matched.map(searchable), sort) : matched;
  const edit = can(ctx, "data.edit");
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
        <input name="q" defaultValue={q} placeholder="Search items" style={{ flex: "2 1 200px", width: "auto" }} />
        <select name="in" defaultValue={field} style={{ flex: "0 1 150px", width: "auto" }} aria-label="Search in">
          {SEARCH_FIELDS.map((f) => <option key={f} value={f}>Search in: {SEARCH_FIELD_LABEL[f]}</option>)}
        </select>
        <select name="cat" defaultValue={cat} style={{ flex: "1 1 160px", width: "auto" }} aria-label="Category">
          <option value="">All categories</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.depth ? "\u00a0\u00a0\u00a0" : ""}{c.depth ? c.name : c.label}</option>)}
          <option value="none">No category</option>
        </select>
        <select name="sort" defaultValue={sort ?? ""} style={{ flex: "0 1 170px", width: "auto" }} aria-label="Sort by">
          <option value="">Sort by: Category</option>
          {SORT_FIELDS.map((f) => <option key={f} value={f}>Sort by: {SORT_FIELD_LABEL[f]}</option>)}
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
        grouped={!sort}
        stores={stores}
      />
    </>
  );
}
