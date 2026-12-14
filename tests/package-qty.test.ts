import { describe, it, expect } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, newCompany } from "./helpers";
import { itemStoreLinks } from "@/db/schema";
import { createItem, listItems, updateItem, type ItemInput } from "@/server/items";
import { exportCsv, importCsv } from "@/server/import-export";
import { parsePackQty, perUnitCents, formatQty } from "@/lib/money";

const HD = "https://www.homedepot.com/p/312528776";
const LOWES = "https://www.lowes.com/pd/Screws-100-ct/1000525943";

describe("units per package", () => {
  it("parses and divides", () => {
    expect(parsePackQty("100")).toBe(100000);
    expect(parsePackQty("12.5")).toBe(12500);
    expect(parsePackQty("")).toBeNull();
    expect(() => parsePackQty("0")).toThrow();
    expect(() => parsePackQty("abc")).toThrow();
    expect(perUnitCents(897, 100000)).toBe(9);
    expect(perUnitCents(4998, 250000)).toBe(20);
    expect(perUnitCents(897, null)).toBe(897);
    expect(formatQty(12500)).toBe("12.5");
  });

  it("costs items per unit and compares stores per unit", async () => {
    const d = await db();
    const ctx = await newCompany("Pack Co");
    const base: ItemInput = {
      name: "Deck screws", unit: "ea", categoryId: null, markupBpOverride: 2000, laborCents: 0, costSource: "lowest", manualCostCents: null, notes: "",
      links: { homedepot: HD, lowes: LOWES }, packs: { homedepot: 100000, lowes: 50000 },
    };
    const id = await createItem(d, ctx, base);
    // HD $8.97 for 100, Lowe's $5.00 for 50: HD is cheaper per screw even though its box costs more.
    await d.update(itemStoreLinks).set({ priceCents: 897 }).where(and(eq(itemStoreLinks.itemId, id), eq(itemStoreLinks.retailer, "homedepot")));
    await d.update(itemStoreLinks).set({ priceCents: 500 }).where(and(eq(itemStoreLinks.itemId, id), eq(itemStoreLinks.retailer, "lowes")));
    let [it1] = await listItems(d, ctx, { ids: [id] });
    expect(it1.links.find((l) => l.retailer === "homedepot")).toMatchObject({ priceCents: 897, packQtyX1000: 100000, unitPriceCents: 9 });
    expect(it1.priced).toMatchObject({ costCents: 9, costFrom: "homedepot", sellCents: 11 });

    // Changing only the package size keeps the store price.
    await updateItem(d, ctx, id, { ...base, packs: { homedepot: 10000, lowes: 50000 } });
    [it1] = await listItems(d, ctx, { ids: [id] });
    expect(it1.links.find((l) => l.retailer === "homedepot")).toMatchObject({ priceCents: 897, unitPriceCents: 90 });
    expect(it1.priced).toMatchObject({ costCents: 10, costFrom: "lowes" });

    // Saving without packs (e.g. from elsewhere) leaves package sizes alone.
    await updateItem(d, ctx, id, { ...base, packs: undefined, notes: "x" });
    [it1] = await listItems(d, ctx, { ids: [id] });
    expect(it1.links.find((l) => l.retailer === "homedepot")?.packQtyX1000).toBe(10000);

    await expect(updateItem(d, ctx, id, { ...base, packs: { homedepot: 0 } })).rejects.toThrow(/Units per package/);
  });

  it("round-trips package sizes through CSV", async () => {
    const d = await db();
    const ctx = await newCompany("Pack CSV Co");
    const r = await importCsv(d, ctx, `name,unit,homedepot_url,homedepot_per_package\nWire 12/2,ft,${HD},250\n`);
    expect(r.errors).toEqual([]);
    const csv = await exportCsv(d, ctx);
    const [head, row] = csv.trim().split(/\r?\n/);
    const cols = head.split(",");
    expect(row.split(",")[cols.indexOf("homedepot_per_package")]).toBe("250");
    // Re-import without the column keeps the size.
    await importCsv(d, ctx, `name,notes\nWire 12/2,roll\n`);
    const [w] = await listItems(d, ctx);
    expect(w.links[0].packQtyX1000).toBe(250000);
  });
});

describe("store SKUs", () => {
  it("saves, keeps, searches and exports SKUs", async () => {
    const d = await db();
    const ctx = await newCompany("Sku Co");
    const base: ItemInput = {
      name: "Joist hanger", unit: "ea", categoryId: null, markupBpOverride: null, laborCents: 0, costSource: "lowest", manualCostCents: null, notes: "",
      links: { homedepot: HD, lowes: LOWES }, skus: { homedepot: "SKU # 1001234", lowes: "" },
    };
    const id = await createItem(d, ctx, base);
    let [it1] = await listItems(d, ctx, { ids: [id] });
    expect(Object.fromEntries(it1.links.map((l) => [l.retailer, l.sku]))).toEqual({ homedepot: "1001234", lowes: null });
    // Saving without SKUs keeps them.
    await updateItem(d, ctx, id, { ...base, skus: undefined, notes: "x" });
    [it1] = await listItems(d, ctx, { ids: [id] });
    expect(it1.links.find((l) => l.retailer === "homedepot")?.sku).toBe("1001234");
    await createItem(d, ctx, { ...base, name: "Other", links: {}, skus: {} });
    expect((await listItems(d, ctx, { search: "1001234" })).map((i) => i.name)).toEqual(["Joist hanger"]);
    expect((await listItems(d, ctx, { search: "1000525943" })).map((i) => i.name)).toEqual(["Joist hanger"]);
    expect((await listItems(d, ctx, { search: "hanger" })).map((i) => i.name)).toEqual(["Joist hanger"]);
    const [head, ...rows] = (await exportCsv(d, ctx)).trim().split(/\r?\n/);
    const cols = head.split(",");
    expect(rows.find((r) => r.startsWith("Joist"))!.split(",")[cols.indexOf("homedepot_sku")]).toBe("1001234");
    await importCsv(d, ctx, `name,lowes_sku\nJoist hanger,77881\n`);
    [it1] = await listItems(d, ctx, { ids: [id] });
    expect(Object.fromEntries(it1.links.map((l) => [l.retailer, l.sku]))).toEqual({ homedepot: "1001234", lowes: "77881" });
  });
});

describe("manufacturer and model", () => {
  it("saves, keeps, exports and imports them", async () => {
    const d = await db();
    const ctx = await newCompany("Brand Co");
    const base: ItemInput = {
      name: "Drill", unit: "ea", categoryId: null, markupBpOverride: null, laborCents: 0, costSource: "manual", manualCostCents: 9900, notes: "",
      links: {}, manufacturer: " DEWALT ", modelNumber: "Model # DCD794D1",
    };
    const id = await createItem(d, ctx, base);
    let [it1] = await listItems(d, ctx, { ids: [id] });
    expect(it1).toMatchObject({ manufacturer: "DEWALT", modelNumber: "DCD794D1" });
    await updateItem(d, ctx, id, { ...base, manufacturer: undefined, modelNumber: undefined, notes: "x" });
    [it1] = await listItems(d, ctx, { ids: [id] });
    expect(it1).toMatchObject({ manufacturer: "DEWALT", modelNumber: "DCD794D1" });
    expect((await listItems(d, ctx, { search: "dewalt" })).length).toBe(1);
    const [head, row] = (await exportCsv(d, ctx)).trim().split(/\r?\n/);
    const cols = head.split(",");
    expect(row.split(",")[cols.indexOf("model_number")]).toBe("DCD794D1");
    await importCsv(d, ctx, `name,brand\nDrill,Milwaukee\n`);
    [it1] = await listItems(d, ctx, { ids: [id] });
    expect(it1).toMatchObject({ manufacturer: "Milwaukee", modelNumber: "DCD794D1" });
  });
});
