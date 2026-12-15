import { hoursInput } from "@/lib/money";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listItems } from "@/server/items";
import { listCategories } from "@/server/categories";
import { shownRetailers } from "@/server/stores";
import { can } from "@/server/permissions";
import { formatQty } from "@/lib/money";
import { ItemManager, type ManagerItem } from "./item-manager";

const d = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));

export default async function ItemManagerPage() {
  const { ctx } = await requireContext();
  const db = await getDb();
  const [list, cats, stores] = await Promise.all([listItems(db, ctx), listCategories(db, ctx), shownRetailers(db, ctx)]);
  const items: ManagerItem[] = list.map((i) => {
    const link = (r: string) => i.links.find((l) => l.retailer === r)?.url ?? "";
    const sku = (r: string) => i.links.find((l) => l.retailer === r)?.sku ?? "";
    const pack = (r: string) => formatQty(i.links.find((l) => l.retailer === r)?.packQtyX1000);
    return {
      id: i.id,
      name: i.name,
      unit: i.unit,
      categoryId: i.categoryId ? String(i.categoryId) : "",
      costSource: i.costSource,
      manualCost: d(i.manualCostCents),
      markupOverride: i.markupBpOverride === null ? "" : String(i.markupBpOverride / 100),
      labor: i.laborHoursX10000 !== null ? hoursInput(i.laborHoursX10000) : i.laborCents ? d(i.laborCents) : "",
      laborType: i.laborHoursX10000 === null && i.laborCents ? "dollars" : "hours",
      notes: i.notes ?? "",
      manufacturer: i.manufacturer ?? "",
      modelNumber: i.modelNumber ?? "",
      homedepot: link("homedepot"),
      lowes: link("lowes"),
      menards: link("menards"),
      pack_homedepot: pack("homedepot"),
      pack_lowes: pack("lowes"),
      pack_menards: pack("menards"),
      sku_homedepot: sku("homedepot"),
      sku_lowes: sku("lowes"),
      sku_menards: sku("menards"),
      costCents: i.priced.costCents,
      sellCents: i.priced.sellCents,
    };
  });
  return <ItemManager items={items} categories={cats.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId, markupBp: c.markupBp }))} canEdit={can(ctx, "data.edit")} stores={stores} />;
}
