import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { getEstimate } from "@/server/estimates";
import { listCustomers } from "@/server/customers";
import { listItems } from "@/server/items";
import { listAssemblies } from "@/server/assemblies";
import { listCategories } from "@/server/categories";
import { can } from "@/server/permissions";
import { NotFoundError } from "@/server/errors";
import { EstimateEditor } from "./estimate-editor";

export default async function EstimatePage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireContext();
  const id = Number((await params).id);
  const db = await getDb();
  let data;
  try {
    data = await getEstimate(db, ctx, id);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const [custs, items, cats] = await Promise.all([listCustomers(db, ctx), listItems(db, ctx), listCategories(db, ctx)]);
  const asms = await listAssemblies(db, ctx, { itemList: items });
  const { estimate, lines } = data;
  return (
    <EstimateEditor
      key={estimate.id}
      canEdit={can(ctx.role, "data.edit")}
      estimate={{
        id: estimate.id,
        number: estimate.number,
        customerId: estimate.customerId,
        jobName: estimate.jobName ?? "",
        jobAddress: estimate.jobAddress ?? "",
        estimateDate: estimate.estimateDate,
        status: estimate.status,
        taxBp: estimate.taxBp,
        laborRateCents: estimate.laborRateCents,
        notes: estimate.notes ?? "",
        lines: lines.map((l) => ({
          kind: l.kind, itemId: l.itemId, assemblyId: l.assemblyId, description: l.description, unit: l.unit ?? "", qtyX1000: l.qtyX1000,
          materialCents: l.materialCents, costCents: l.costCents, laborCents: l.laborCents, laborHoursX10000: l.laborHoursX10000,
        })),
      }}
      assemblies={asms.map((a) => ({
        id: a.id, name: a.name, unit: a.unit,
        materialCents: a.price.materialCents, costCents: a.price.costCents, laborCents: a.price.laborCents, laborHoursX10000: a.price.laborHoursX10000,
        components: a.components.map((c) => ({ itemId: c.itemId, qtyX1000: c.qtyX1000 })),
        extraLaborCents: a.laborCents, extraLaborHoursX10000: a.laborHoursX10000,
      }))}
      categories={cats.map((c) => ({ id: c.id, name: c.label, markupBp: c.markupBp }))}
      customers={custs.map((c) => ({ id: c.id, name: c.name, phone: c.cellPhone || c.phone || "", address: c.address ?? "" }))}
      items={items.map((i) => ({
        id: i.id, name: i.name, unit: i.unit, categoryName: i.categoryName, skus: i.links.map((l) => l.sku).filter(Boolean).join(" "), manufacturer: i.manufacturer, modelNumber: i.modelNumber,
        sellCents: i.priced.sellCents, costCents: i.priced.costCents, laborCents: i.priced.laborCents, laborHoursX10000: i.priced.laborHoursX10000,
      }))}
    />
  );
}
