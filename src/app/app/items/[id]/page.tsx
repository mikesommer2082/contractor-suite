import { hoursInput } from "@/lib/money";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listCategories } from "@/server/categories";
import { shownRetailers } from "@/server/stores";
import { listItems } from "@/server/items";
import { can } from "@/server/permissions";
import { ItemForm } from "../item-form";
import { formatQty } from "@/lib/money";

const dollars = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));

export default async function ItemPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { ctx } = await requireContext();
  const id = Number((await params).id);
  const { saved } = await searchParams;
  const db = await getDb();
  const [item] = Number.isInteger(id) ? await listItems(db, ctx, { ids: [id] }) : [];
  if (!item) notFound();
  const [cats, stores] = await Promise.all([listCategories(db, ctx), shownRetailers(db, ctx)]);
  const link = (r: "homedepot" | "lowes" | "menards") => item.links.find((l) => l.retailer === r)?.url ?? "";
  const sku = (r: "homedepot" | "lowes" | "menards") => item.links.find((l) => l.retailer === r)?.sku ?? "";
  const pack = (r: "homedepot" | "lowes" | "menards") => formatQty(item.links.find((l) => l.retailer === r)?.packQtyX1000);
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>{item.name}</h1>
        {can(ctx, "data.edit") ? <Link className="btn secondary" href="/app/items/new">+ Add another item</Link> : null}
      </div>
      {saved ? <p className="ok">Item added.</p> : null}
      <ItemForm
        stores={stores}
        canEdit={can(ctx, "data.edit")}
        categories={cats.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId, markupBp: c.markupBp }))}
        item={{
          id: item.id,
          name: item.name,
          unit: item.unit,
          categoryId: item.categoryId,
          markupOverride: item.markupBpOverride === null ? "" : String(item.markupBpOverride / 100),
          labor: item.laborHoursX10000 !== null ? hoursInput(item.laborHoursX10000) : item.laborCents ? dollars(item.laborCents) : "",
          laborType: item.laborHoursX10000 === null && item.laborCents ? "dollars" : "hours",
          costSource: item.costSource,
          manualCost: dollars(item.manualCostCents),
          notes: item.notes ?? "",
          manufacturer: item.manufacturer ?? "",
          modelNumber: item.modelNumber ?? "",
          links: { homedepot: link("homedepot"), lowes: link("lowes"), menards: link("menards") },
          packs: { homedepot: pack("homedepot"), lowes: pack("lowes"), menards: pack("menards") },
          skus: { homedepot: sku("homedepot"), lowes: sku("lowes"), menards: sku("menards") },
          prices: item.links.map((l) => ({ retailer: l.retailer, priceCents: l.priceCents, unitPriceCents: l.unitPriceCents, pricedAt: l.pricedAt ? l.pricedAt.toISOString() : null, lastError: l.lastError })),
          priced: item.priced,
        }}
      />
    </>
  );
}
