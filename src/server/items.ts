import { and, asc, eq, inArray, like, isNull, or, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { categories, itemStoreLinks, items, COST_SOURCES, RETAILERS, type CostSource, type Retailer } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { listCategories } from "./categories";
import { NotFoundError, UserError } from "./errors";
import { productIdFromUrl, retailerFromUrl, RETAILER_LABEL } from "@/lib/retailers";
import { priceItem, type StorePrices } from "@/lib/pricing";
import { perUnitCents } from "@/lib/money";

// Items in the company's pricing database. Every query is filtered by ctx.companyId.

export type ItemInput = {
  name: string;
  unit: string;
  categoryId: number | null;
  markupBpOverride: number | null;
  laborCents: number;
  laborHoursX10000?: number | null;
  costSource: string;
  manualCostCents: number | null;
  notes: string;
  // undefined = leave the stored value alone.
  manufacturer?: string;
  modelNumber?: string;
  links: Partial<Record<Retailer, string>>;
  // Units per store package, in thousandths; blank (null) means 1.
  packs?: Partial<Record<Retailer, number | null>>;
  // Store item numbers; undefined = leave the stored SKUs alone.
  skus?: Partial<Record<Retailer, string>>;
};

export type StoreLinkView = {
  retailer: Retailer;
  url: string;
  productId: string | null;
  // The store's price for its package, and that price per item unit.
  priceCents: number | null;
  packQtyX1000: number | null;
  sku: string | null;
  unitPriceCents: number | null;
  pricedAt: Date | null;
  inStock: boolean | null;
  lastError: string | null;
};

export type ItemView = {
  id: number;
  name: string;
  unit: string;
  categoryId: number | null;
  categoryName: string | null;
  categoryMarkupBp: number | null;
  markupBpOverride: number | null;
  laborCents: number;
  laborHoursX10000: number | null;
  costSource: CostSource;
  manualCostCents: number | null;
  notes: string | null;
  manufacturer: string | null;
  modelNumber: string | null;
  links: StoreLinkView[];
  priced: ReturnType<typeof priceItem>;
};

async function checkCategory(db: Db, ctx: TenantContext, categoryId: number | null) {
  if (categoryId === null) return;
  const [c] = await db.select({ id: categories.id }).from(categories).where(and(eq(categories.id, categoryId), eq(categories.companyId, ctx.companyId)));
  if (!c) throw new UserError("Pick a category from the list.");
}

function clean(input: ItemInput) {
  const name = input.name.trim();
  if (!name) throw new UserError("Enter an item name.");
  if (!(COST_SOURCES as readonly string[]).includes(input.costSource)) throw new UserError("Pick where the cost comes from.");
  if (input.costSource === "manual" && input.manualCostCents === null) throw new UserError("Enter the manual cost, or pick a store as the cost source.");
  const laborHoursX10000 = input.laborHoursX10000 ?? null;
  if (laborHoursX10000 !== null && (laborHoursX10000 < 0 || laborHoursX10000 > 10_000_000)) throw new UserError("Labor hours must be between 0 and 1000.");
  if (input.laborCents < 0 || (input.manualCostCents ?? 0) < 0) throw new UserError("Amounts can't be negative.");
  if (input.markupBpOverride !== null && (input.markupBpOverride < 0 || input.markupBpOverride > 100000)) throw new UserError("Markup must be between 0% and 1000%.");
  // packQtyX1000 undefined = leave the stored package size alone (callers that don't send packs).
  const links: LinkInput[] = [];
  for (const retailer of RETAILERS) {
    const url = (input.links[retailer] ?? "").trim();
    if (!url) continue;
    if (retailerFromUrl(url) !== retailer) throw new UserError(`The ${RETAILER_LABEL[retailer]} link must be a ${RETAILER_LABEL[retailer]} product page.`);
    const productId = productIdFromUrl(retailer, url);
    if (!productId) throw new UserError(`Couldn't find the product number in the ${RETAILER_LABEL[retailer]} link. Copy the link from the product's own page.`);
    let packQtyX1000 = input.packs ? input.packs[retailer] ?? null : undefined;
    if (packQtyX1000 != null && (packQtyX1000 <= 0 || packQtyX1000 > 1_000_000_000)) throw new UserError("Units per package must be between 0.001 and 1,000,000.");
    if (packQtyX1000 === 1000) packQtyX1000 = null;
    const sku = input.skus ? (input.skus[retailer] ?? "").replace(/^\s*(sku|item)\s*#?\s*/i, "").trim().slice(0, 40) || null : undefined;
    links.push({ retailer, url: url.slice(0, 1000), productId, packQtyX1000, sku });
  }
  return {
    values: {
      name: name.slice(0, 200),
      unit: (input.unit.trim() || "ea").slice(0, 30),
      categoryId: input.categoryId,
      markupBpOverride: input.markupBpOverride,
      laborCents: laborHoursX10000 === null ? input.laborCents : 0,
      laborHoursX10000,
      costSource: input.costSource as CostSource,
      manualCostCents: input.manualCostCents,
      notes: input.notes.trim().slice(0, 1000) || null,
      ...(input.manufacturer !== undefined ? { manufacturer: input.manufacturer.trim().slice(0, 100) || null } : {}),
      ...(input.modelNumber !== undefined ? { modelNumber: input.modelNumber.replace(/^\s*model\s*#?\s*/i, "").trim().slice(0, 60) || null } : {}),
    },
    links,
  };
}

type LinkInput = { retailer: Retailer; url: string; productId: string; packQtyX1000: number | null | undefined; sku: string | null | undefined };

async function writeLinks(db: Db, ctx: TenantContext, itemId: number, links: LinkInput[]) {
  const existing = await db.select().from(itemStoreLinks).where(and(eq(itemStoreLinks.itemId, itemId), eq(itemStoreLinks.companyId, ctx.companyId)));
  for (const retailer of RETAILERS) {
    const want = links.find((l) => l.retailer === retailer);
    const have = existing.find((l) => l.retailer === retailer);
    if (!want && have) await db.delete(itemStoreLinks).where(eq(itemStoreLinks.id, have.id));
    else if (want && !have) await db.insert(itemStoreLinks).values({ companyId: ctx.companyId, itemId, ...want, packQtyX1000: want.packQtyX1000 ?? null, sku: want.sku ?? null });
    else if (want && have && (have.url !== want.url || have.productId !== want.productId)) {
      // A new product link means the old price no longer applies.
      await db
        .update(itemStoreLinks)
        .set({ url: want.url, productId: want.productId, ...(want.packQtyX1000 !== undefined ? { packQtyX1000: want.packQtyX1000 } : {}), sku: want.sku ?? null, priceCents: null, regularPriceCents: null, inStock: null, pricedAt: null, lastError: null })
        .where(eq(itemStoreLinks.id, have.id));
    } else if (want && have) {
      // Same product: a new package size or SKU keeps the store price.
      const set: { packQtyX1000?: number | null; sku?: string | null } = {};
      if (want.packQtyX1000 !== undefined && have.packQtyX1000 !== want.packQtyX1000) set.packQtyX1000 = want.packQtyX1000;
      if (want.sku !== undefined && have.sku !== want.sku) set.sku = want.sku;
      if (Object.keys(set).length) await db.update(itemStoreLinks).set(set).where(eq(itemStoreLinks.id, have.id));
    }
  }
}

export async function createItem(db: Db, ctx: TenantContext, input: ItemInput): Promise<number> {
  assertCan(ctx.role, "data.edit");
  const { values, links } = clean(input);
  await checkCategory(db, ctx, values.categoryId);
  return db.transaction(async (tx) => {
    const [r] = await tx.insert(items).values({ ...values, companyId: ctx.companyId }).$returningId();
    await writeLinks(tx as unknown as Db, ctx, r.id, links);
    return r.id;
  });
}

export async function updateItem(db: Db, ctx: TenantContext, id: number, input: ItemInput) {
  assertCan(ctx.role, "data.edit");
  const { values, links } = clean(input);
  await checkCategory(db, ctx, values.categoryId);
  await db.transaction(async (tx) => {
    const res = await tx.update(items).set(values).where(and(eq(items.id, id), eq(items.companyId, ctx.companyId)));
    if (res[0].affectedRows === 0) throw new NotFoundError("Item not found.");
    await writeLinks(tx as unknown as Db, ctx, id, links);
  });
}

export async function deleteItem(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.edit");
  const res = await db.delete(items).where(and(eq(items.id, id), eq(items.companyId, ctx.companyId)));
  if (res[0].affectedRows === 0) throw new NotFoundError("Item not found.");
}

export async function moveItemsToCategory(db: Db, ctx: TenantContext, ids: number[], categoryId: number | null) {
  assertCan(ctx.role, "data.edit");
  if (!ids.length) return;
  await checkCategory(db, ctx, categoryId);
  await db.update(items).set({ categoryId }).where(and(inArray(items.id, ids), eq(items.companyId, ctx.companyId)));
}

export type ItemFilter = { search?: string; categoryId?: number | "none"; ids?: number[] };

export async function listItems(db: Db, ctx: TenantContext, filter: ItemFilter = {}): Promise<ItemView[]> {
  assertCan(ctx.role, "data.view");
  const where: SQL[] = [eq(items.companyId, ctx.companyId)];
  if (filter.search?.trim()) {
    const pat = `%${filter.search.trim().replace(/[%_\\]/g, "\\$&")}%`;
    // Name, manufacturer, model number, or a store SKU / product number.
    const bySku = db
      .select({ id: itemStoreLinks.itemId })
      .from(itemStoreLinks)
      .where(and(eq(itemStoreLinks.companyId, ctx.companyId), or(like(itemStoreLinks.sku, pat), like(itemStoreLinks.productId, pat))));
    where.push(or(like(items.name, pat), like(items.manufacturer, pat), like(items.modelNumber, pat), inArray(items.id, bySku))!);
  }
  const cats = await listCategories(db, ctx);
  if (filter.categoryId === "none") where.push(isNull(items.categoryId));
  else if (typeof filter.categoryId === "number") {
    // A main category includes its sub-categories.
    const ids = cats.filter((c) => c.id === filter.categoryId || c.parentId === filter.categoryId).map((c) => c.id);
    where.push(inArray(items.categoryId, ids.length ? ids : [-1]));
  }
  if (filter.ids) {
    if (!filter.ids.length) return [];
    where.push(inArray(items.id, filter.ids));
  }
  const rows = await db
    .select({ item: items })
    .from(items)
    .where(and(...where))
    .orderBy(asc(items.name));
  if (!rows.length) return [];
  const linkRows = await db
    .select()
    .from(itemStoreLinks)
    .where(and(eq(itemStoreLinks.companyId, ctx.companyId), inArray(itemStoreLinks.itemId, rows.map((r) => r.item.id))));
  const catById = new Map(cats.map((c, i) => [c.id, { ...c, order: i }]));
  // Display order: by category (main, then its sub-categories), then by name; no category last.
  rows.sort((a, b) => {
    const oa = a.item.categoryId !== null ? catById.get(a.item.categoryId)?.order ?? 1e9 : 1e9;
    const ob = b.item.categoryId !== null ? catById.get(b.item.categoryId)?.order ?? 1e9 : 1e9;
    return oa - ob || a.item.name.localeCompare(b.item.name);
  });
  return rows.map(({ item }) => {
    const cat = item.categoryId !== null ? catById.get(item.categoryId) : undefined;
    const categoryName = cat?.label;
    const categoryMarkupBp = cat?.markupBp;
    const links = linkRows
      .filter((l) => l.itemId === item.id)
      .map((l) => ({
        retailer: l.retailer, url: l.url, productId: l.productId, priceCents: l.priceCents, packQtyX1000: l.packQtyX1000, sku: l.sku,
        unitPriceCents: perUnitCents(l.priceCents, l.packQtyX1000), pricedAt: l.pricedAt, inStock: l.inStock, lastError: l.lastError,
      }));
    // Costs compare and use the price per unit, so a 100-pack and a 50-pack compare fairly.
    const prices: StorePrices = {};
    for (const l of links) prices[l.retailer] = l.unitPriceCents;
    return {
      id: item.id,
      name: item.name,
      unit: item.unit,
      categoryId: item.categoryId,
      categoryName: categoryName ?? null,
      categoryMarkupBp: categoryMarkupBp ?? null,
      markupBpOverride: item.markupBpOverride,
      laborCents: item.laborCents,
      laborHoursX10000: item.laborHoursX10000,
      costSource: item.costSource,
      manualCostCents: item.manualCostCents,
      notes: item.notes,
      manufacturer: item.manufacturer,
      modelNumber: item.modelNumber,
      links,
      priced: priceItem({
        costSource: item.costSource,
        prices,
        manualCostCents: item.manualCostCents,
        markupBpOverride: item.markupBpOverride,
        categoryMarkupBp: categoryMarkupBp ?? null,
        laborCents: item.laborCents,
        laborHoursX10000: item.laborHoursX10000,
      }),
    };
  });
}

export async function getItem(db: Db, ctx: TenantContext, id: number): Promise<ItemView> {
  assertCan(ctx.role, "data.view");
  const [found] = await listItems(db, ctx, { ids: [id] });
  if (!found) throw new NotFoundError("Item not found.");
  return found;
}
