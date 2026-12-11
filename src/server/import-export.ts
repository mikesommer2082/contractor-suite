import { and, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { categories, items, COST_SOURCES, RETAILERS, type Retailer } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { UserError } from "./errors";
import { listItems, createItem, updateItem, type ItemInput } from "./items";
import { parseCsv, toCsv } from "@/lib/csv";
import { parseDollars, parseHours, parsePercent } from "@/lib/money";

// Spreadsheet import and export of the pricing database.

export const EXPORT_HEADERS = [
  "name", "unit", "category", "category_markup_pct", "markup_override_pct", "labor", "labor_hours", "cost_source", "manual_cost",
  "homedepot_url", "lowes_url", "menards_url", "homedepot_price", "lowes_price", "menards_price", "cost", "sell", "total", "notes",
];

const dollars = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));
const pct = (bp: number | null) => (bp === null ? "" : String(bp / 100));

export async function exportCsv(db: Db, ctx: TenantContext): Promise<string> {
  const list = await listItems(db, ctx);
  const rows: unknown[][] = [EXPORT_HEADERS];
  for (const i of list) {
    const link = (r: Retailer) => i.links.find((l) => l.retailer === r);
    rows.push([
      i.name, i.unit, i.categoryName ?? "", pct(i.categoryMarkupBp), pct(i.markupBpOverride), i.laborHoursX100 === null ? dollars(i.laborCents) : "", i.laborHoursX100 === null ? "" : String(i.laborHoursX100 / 100), i.costSource, dollars(i.manualCostCents),
      link("homedepot")?.url ?? "", link("lowes")?.url ?? "", link("menards")?.url ?? "",
      dollars(link("homedepot")?.priceCents ?? null), dollars(link("lowes")?.priceCents ?? null), dollars(link("menards")?.priceCents ?? null),
      dollars(i.priced.costCents), dollars(i.priced.sellCents), dollars(i.priced.totalCents), i.notes ?? "",
    ]);
  }
  return toCsv(rows);
}

// Accepted column names (lowercase, spaces and symbols ignored) for each field.
const ALIASES: Record<string, string[]> = {
  name: ["name", "item", "itemname", "description"],
  unit: ["unit", "uom", "units"],
  category: ["category", "categoryname"],
  categoryMarkup: ["categorymarkuppct", "categorymarkup"],
  markupOverride: ["markupoverridepct", "markupoverride", "markuppct", "markup", "itemmarkup"],
  labor: ["labor", "laborperunit", "laborcost", "labordollars"],
  laborHours: ["laborhours", "laborhrs", "hours", "hoursperunit"],
  costSource: ["costsource", "source", "pricesource"],
  manualCost: ["manualcost", "manualprice", "cost"],
  homedepot: ["homedepoturl", "homedepot", "hdurl", "hdlink", "homedepotlink"],
  lowes: ["lowesurl", "lowes", "loweslink"],
  menards: ["menardsurl", "menards", "menardslink"],
  notes: ["notes", "note", "comments"],
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z]/g, "");

export type ImportResult = { created: number; updated: number; categoriesCreated: number; errors: string[] };

export async function importCsv(db: Db, ctx: TenantContext, text: string): Promise<ImportResult> {
  assertCan(ctx.role, "data.edit");
  if (text.length > 2_000_000) throw new UserError("That file is too big. Split it into files under 2 MB.");
  const rows = parseCsv(text);
  if (rows.length < 2) throw new UserError("The file needs a header row and at least one item.");
  if (rows.length > 5001) throw new UserError("Import up to 5,000 items at a time.");
  const header = rows[0].map(norm);
  const col: Record<string, number> = {};
  for (const [key, names] of Object.entries(ALIASES)) {
    const idx = header.findIndex((h) => names.includes(h));
    if (idx >= 0 && !Object.values(col).includes(idx)) col[key] = idx;
  }
  if (col.name === undefined) throw new UserError("Couldn't find a 'name' column in the first row.");
  const get = (r: string[], key: string) => (col[key] === undefined ? "" : (r[col[key]] ?? "").trim());

  const existingCats = await db.select().from(categories).where(eq(categories.companyId, ctx.companyId));
  const catByName = new Map(existingCats.map((c) => [c.name.toLowerCase(), c]));
  const existingItems = await db.select({ id: items.id, name: items.name }).from(items).where(eq(items.companyId, ctx.companyId));
  const itemByName = new Map(existingItems.map((i) => [i.name.toLowerCase(), i.id]));
  const current = new Map((await listItems(db, ctx)).map((i) => [i.id, i]));
  const has = (key: string) => col[key] !== undefined;
  const result: ImportResult = { created: 0, updated: 0, categoriesCreated: 0, errors: [] };

  for (let n = 1; n < rows.length; n++) {
    const r = rows[n];
    const line = n + 1;
    try {
      const name = get(r, "name");
      if (!name) continue;
      let categoryId: number | null = null;
      const catName = get(r, "category");
      if (catName) {
        let cat = catByName.get(catName.toLowerCase());
        const markup = parsePercent(get(r, "categoryMarkup"));
        if (!cat) {
          const [c] = await db.insert(categories).values({ companyId: ctx.companyId, name: catName.slice(0, 120), markupBp: markup ?? 0 }).$returningId();
          cat = { id: c.id, companyId: ctx.companyId, name: catName, markupBp: markup ?? 0, createdAt: new Date() };
          catByName.set(catName.toLowerCase(), cat);
          result.categoriesCreated++;
        } else if (markup !== null && markup !== cat.markupBp) {
          await db.update(categories).set({ markupBp: markup }).where(and(eq(categories.id, cat.id), eq(categories.companyId, ctx.companyId)));
          cat.markupBp = markup;
        }
        categoryId = cat.id;
      }
      const sourceRaw = get(r, "costSource").toLowerCase().replace(/[^a-z]/g, "");
      const costSource = sourceRaw === "" ? "lowest" : sourceRaw === "hd" ? "homedepot" : sourceRaw;
      if (!(COST_SOURCES as readonly string[]).includes(costSource)) throw new UserError(`cost source "${get(r, "costSource")}" should be lowest, homedepot, lowes, menards or manual`);
      const links: Partial<Record<Retailer, string>> = {};
      for (const retailer of RETAILERS) links[retailer] = get(r, retailer);
      const input: ItemInput = {
        name,
        unit: get(r, "unit"),
        categoryId,
        markupBpOverride: parsePercent(get(r, "markupOverride")),
        laborCents: parseDollars(get(r, "labor")) ?? 0,
        laborHoursX100: get(r, "laborHours") ? parseHours(get(r, "laborHours")) : null,
        costSource,
        manualCostCents: parseDollars(get(r, "manualCost")),
        notes: get(r, "notes"),
        links,
      };
      const existing = itemByName.get(name.toLowerCase());
      const old = existing ? current.get(existing) : undefined;
      if (existing && old) {
        // Columns missing from the file keep the item's current values.
        const keep: ItemInput = {
          name,
          unit: has("unit") ? input.unit : old.unit,
          categoryId: has("category") ? input.categoryId : old.categoryId,
          markupBpOverride: has("markupOverride") ? input.markupBpOverride : old.markupBpOverride,
          laborCents: has("labor") || has("laborHours") ? input.laborCents : old.laborCents,
          laborHoursX100: has("labor") || has("laborHours") ? input.laborHoursX100 : old.laborHoursX100,
          costSource: has("costSource") ? input.costSource : old.costSource,
          manualCostCents: has("manualCost") ? input.manualCostCents : old.manualCostCents,
          notes: has("notes") ? input.notes : old.notes ?? "",
          links: Object.fromEntries(RETAILERS.map((rt) => [rt, has(rt) ? links[rt] : old.links.find((l) => l.retailer === rt)?.url ?? ""])),
        };
        await updateItem(db, ctx, existing, keep);
        result.updated++;
      } else {
        const id = await createItem(db, ctx, input);
        itemByName.set(name.toLowerCase(), id);
        current.set(id, (await listItems(db, ctx, { ids: [id] }))[0]);
        result.created++;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (result.errors.length < 50) result.errors.push(`Row ${line}: ${msg}`);
    }
  }
  return result;
}
