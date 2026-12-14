import type { ItemView } from "@/server/items";

// The item fields the assembly editor needs (per item unit).
export type PickItem = {
  id: number; name: string; unit: string; categoryName: string | null;
  skus: string; manufacturer: string | null; modelNumber: string | null;
  sellCents: number | null; costCents: number | null; laborCents: number; laborHoursX10000: number | null;
};

export function toPickItem(i: ItemView): PickItem {
  return {
    id: i.id, name: i.name, unit: i.unit, categoryName: i.categoryName,
    skus: i.links.map((l) => l.sku).filter(Boolean).join(" "), manufacturer: i.manufacturer, modelNumber: i.modelNumber,
    sellCents: i.priced.sellCents, costCents: i.priced.costCents,
    laborCents: i.priced.laborHoursX10000 === null ? i.priced.laborCents : 0, laborHoursX10000: i.priced.laborHoursX10000,
  };
}
