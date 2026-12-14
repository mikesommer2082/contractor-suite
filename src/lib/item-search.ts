// Filtering and sorting items by name, SKU, model number or manufacturer.
// Shared by the price list, the item grid and every item search box.

export const SEARCH_FIELDS = ["all", "name", "sku", "model", "manufacturer"] as const;
export type SearchField = (typeof SEARCH_FIELDS)[number];
export const SEARCH_FIELD_LABEL: Record<SearchField, string> = {
  all: "Everything", name: "Name", sku: "SKU", model: "Model #", manufacturer: "Manufacturer",
};

export const SORT_FIELDS = ["name", "sku", "model", "manufacturer"] as const;
export type SortField = (typeof SORT_FIELDS)[number];
export const SORT_FIELD_LABEL: Record<SortField, string> = {
  name: "Name", sku: "SKU", model: "Model #", manufacturer: "Manufacturer",
};

export const asSearchField = (v: unknown): SearchField => ((SEARCH_FIELDS as readonly unknown[]).includes(v) ? (v as SearchField) : "all");
export const asSortField = (v: unknown): SortField => ((SORT_FIELDS as readonly unknown[]).includes(v) ? (v as SortField) : "name");

export type Searchable = {
  name: string;
  categoryName?: string | null;
  // Store SKUs, space separated, in Home Depot, Lowe's, Menards order.
  skus?: string | null;
  manufacturer?: string | null;
  modelNumber?: string | null;
};

function fieldText(it: Searchable, field: SearchField): string {
  switch (field) {
    case "name": return it.name;
    case "sku": return it.skus ?? "";
    case "model": return it.modelNumber ?? "";
    case "manufacturer": return it.manufacturer ?? "";
    default: return `${it.name} ${it.categoryName ?? ""} ${it.skus ?? ""} ${it.manufacturer ?? ""} ${it.modelNumber ?? ""}`;
  }
}

// Every typed word must appear in the chosen field. Model numbers and SKUs also match
// with dashes and spaces ignored, so "dcd794" finds "DCD-794".
export function matchesSearch(it: Searchable, text: string, field: SearchField = "all"): boolean {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fieldText(it, field).toLowerCase();
  const squashed = hay.replace(/[\s\-./]/g, "");
  return words.every((w) => hay.includes(w) || squashed.includes(w.replace(/[\-./]/g, "")));
}

function sortKey(it: Searchable, sort: SortField): string {
  switch (sort) {
    case "sku": return (it.skus ?? "").trim().split(/\s+/)[0] ?? "";
    case "model": return it.modelNumber ?? "";
    case "manufacturer": return it.manufacturer ?? "";
    default: return it.name;
  }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

// Sorted copy. Items with a blank sort value go last; ties go by name.
export function sortItems<T extends Searchable>(items: T[], sort: SortField = "name"): T[] {
  return items
    .map((it) => ({ it, k: sortKey(it, sort).trim() }))
    .sort((a, b) => (a.k ? 0 : 1) - (b.k ? 0 : 1) || collator.compare(a.k, b.k) || collator.compare(a.it.name, b.it.name))
    .map((x) => x.it);
}

export function searchItems<T extends Searchable>(items: T[], text: string, field: SearchField = "all", sort: SortField = "name"): T[] {
  return sortItems(items.filter((it) => matchesSearch(it, text, field)), sort);
}

// Short "Manufacturer · Model X · SKU Y" text for a suggestion row.
export function itemIdentity(it: Searchable): string {
  return [it.manufacturer, it.modelNumber ? `Model ${it.modelNumber}` : null, it.skus ? `SKU ${it.skus}` : null].filter(Boolean).join(" · ");
}
