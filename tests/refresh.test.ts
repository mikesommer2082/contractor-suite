import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db, newCompany, newMember } from "./helpers";
import type { TenantContext } from "@/server/context";
import { createItem, getItem, listItems, updateItem, deleteItem, moveItemsToCategory, type ItemInput } from "@/server/items";
import { createCategory } from "@/server/categories";
import { saveStoreSettings, setMonthlyLookupLimit } from "@/server/stores";
import { startRefresh, collectStaleRuns, getJob, planRefresh, collectByApifyRunId } from "@/server/refresh";
import type { ApifyApi, RunInfo } from "@/server/apify";
import { lookups, refreshRuns } from "@/db/schema";

const HD = "https://www.homedepot.com/p/Stud/312528776";
const LOWES = "https://www.lowes.com/pd/2-in-x-4-in-Stud/1000525943";
const MENARDS = "https://www.menards.com/main/x/p-1444451086746-c-13125.htm";

function item(over: Partial<ItemInput> = {}): ItemInput {
  return { name: "2x4 stud", unit: "ea", categoryId: null, markupBpOverride: null, laborCents: 0, costSource: "lowest", manualCostCents: null, notes: "", links: { homedepot: HD, lowes: LOWES, menards: MENARDS }, ...over };
}

// A stand-in for Apify that finishes runs when told to.
class FakeApify implements ApifyApi {
  runs = new Map<string, { actor: string; input: Record<string, unknown>; status: string; rows: Record<string, unknown>[] }>();
  n = 0;
  failStart = new Set<string>();
  // Refuse this many starts as if Apify's memory were full.
  memoryFull = 0;
  async startRun(actor: string, input: unknown): Promise<RunInfo> {
    if ([...this.failStart].some((a) => actor.includes(a))) throw new Error("boom");
    if (this.memoryFull > 0) {
      this.memoryFull--;
      throw new Error("Apify 402: By launching this job you will exceed the memory limit of 8192MB");
    }
    const id = `run${++this.n}x${Math.random().toString(36).slice(2, 10)}`;
    this.runs.set(id, { actor, input: input as Record<string, unknown>, status: "RUNNING", rows: [] });
    return { id, status: "READY", defaultDatasetId: `ds-${id}` };
  }
  async getRun(id: string): Promise<RunInfo> {
    const r = this.runs.get(id)!;
    return { id, status: r.status, defaultDatasetId: `ds-${id}`, usageTotalUsd: 0.01 };
  }
  async getItems(ds: string) {
    return this.runs.get(ds.replace("ds-", ""))!.rows;
  }
  finish(actorPart: string, rows: Record<string, unknown>[], status = "SUCCEEDED") {
    for (const r of this.runs.values()) if (r.actor.includes(actorPart)) Object.assign(r, { status, rows });
  }
}

async function setupStores(ctx: TenantContext) {
  await saveStoreSettings(await db(), ctx, {
    zip: "43130",
    stores: [
      { retailer: "homedepot", storeNumber: "3885", storeName: "Canal Winchester", enabled: true },
      { retailer: "lowes", storeNumber: "0527", storeName: "Lancaster", enabled: true },
      { retailer: "menards", storeNumber: "3234", storeName: "Lancaster", enabled: true },
    ],
  });
}

describe("items", () => {
  it("saves links, reads product numbers and prices items by the rules", async () => {
    const d = await db();
    const owner = await newCompany();
    const cat = await createCategory(d, owner, { name: "Lumber", markupBp: 2500 });
    const id = await createItem(d, owner, item({ categoryId: cat, laborCents: 100 }));
    const it = await getItem(d, owner, id);
    expect(it.links.map((l) => [l.retailer, l.productId])).toEqual([
      ["homedepot", "312528776"],
      ["lowes", "1000525943"],
      ["menards", "1444451086746"],
    ]);
    expect(it.priced.costCents).toBeNull();
    await updateItem(d, owner, id, item({ categoryId: cat, costSource: "manual", manualCostCents: 400, laborCents: 100 }));
    expect((await getItem(d, owner, id)).priced).toMatchObject({ costCents: 400, sellCents: 500, totalCents: 600 });
  });

  it("rejects a link to the wrong store and another company's category", async () => {
    const d = await db();
    const a = await newCompany();
    const b = await newCompany();
    const bCat = await createCategory(d, b, { name: "Paint", markupBp: 0 });
    await expect(createItem(d, a, item({ links: { lowes: HD } }))).rejects.toThrow(/Lowe's link/);
    await expect(createItem(d, a, item({ categoryId: bCat }))).rejects.toThrow(/category/);
    const id = await createItem(d, a, item());
    await expect(moveItemsToCategory(d, a, [id], bCat)).rejects.toThrow(/category/);
  });

  it("keeps companies' items apart", async () => {
    const d = await db();
    const a = await newCompany();
    const b = await newCompany();
    const bItem = await createItem(d, b, item({ name: "B secret item" }));
    expect((await listItems(d, a)).map((i) => i.id)).not.toContain(bItem);
    await expect(getItem(d, a, bItem)).rejects.toThrow(/not found/i);
    await expect(updateItem(d, a, bItem, item({ name: "hacked" }))).rejects.toThrow(/not found/i);
    await expect(deleteItem(d, a, bItem)).rejects.toThrow(/not found/i);
    expect((await getItem(d, b, bItem)).name).toBe("B secret item");
  });

  it("does not let viewers change items", async () => {
    const d = await db();
    const owner = await newCompany();
    const viewer = await newMember(owner, "viewer");
    await expect(createItem(d, viewer, item())).rejects.toThrow(/permission/);
  });
});

describe("price refresh", () => {
  let apify: FakeApify;
  beforeEach(() => {
    apify = new FakeApify();
  });

  it("starts one run per store, records lookups, and saves prices when runs finish", async () => {
    const d = await db();
    const owner = await newCompany();
    await setupStores(owner);
    const a = await createItem(d, owner, item());
    const b = await createItem(d, owner, item({ name: "OSB", manufacturer: "My brand", links: { homedepot: "https://www.homedepot.com/p/202106230" } }));
    const plan = await planRefresh(d, owner, "all");
    expect(plan.lookupCount).toBe(4);
    const jobId = await startRefresh(d, owner, apify, "all");
    expect(apify.runs.size).toBe(3);
    const hdInput = [...apify.runs.values()].find((r) => r.actor.includes("home-depot"))!.input;
    expect(hdInput).toMatchObject({ stores: ["3885"] });
    expect((hdInput.itemIds as string[]).sort()).toEqual(["202106230", "312528776"]);

    apify.finish("home-depot", [
      { item_id: "312528776", price: 3.89, in_stock: true, store_number: "3885", store_sku: "161640", brand: "Pine Co", model: "PS-24" },
      { item_id: "202106230", price: "12.48", store_number: "3885", brand: "LP", model: "OSB716" },
    ]);
    apify.finish("lowes", [{ recordType: "NOTE" }, { recordType: "PRODUCT", productId: "1000525943", price: 3.75, storeId: "0527", itemNumber: "6005" }]);
    apify.finish("menards", []); // not found at the store

    const job = await getJob(d, owner, jobId, apify);
    expect(job).toMatchObject({ status: "done", ok: 3, failed: 1, queued: 0 });
    const stud = await getItem(d, owner, a);
    expect(stud.priced).toMatchObject({ costCents: 375, costFrom: "lowes" });
    expect(stud.links.find((l) => l.retailer === "menards")?.lastError).toMatch(/No price/);
    expect((await getItem(d, owner, b)).priced.costCents).toBe(1248);
    // Store item numbers come in with the prices when the service sends them.
    expect(Object.fromEntries(stud.links.map((l) => [l.retailer, l.sku]))).toEqual({ homedepot: "161640", lowes: "6005", menards: null });
    expect((await getItem(d, owner, b)).links[0].sku).toBeNull();
    // Manufacturer and model fill in only where the item has none.
    expect(stud).toMatchObject({ manufacturer: "Pine Co", modelNumber: "PS-24" });
    expect(await getItem(d, owner, b)).toMatchObject({ manufacturer: "My brand", modelNumber: "OSB716" });
    expect((await listItems(d, owner, { search: "osb716" })).map((i) => i.id)).toEqual([b]);
  });

  it("splits a big store refresh into runs that read at the same time", async () => {
    const d = await db();
    const owner = await newCompany();
    await setupStores(owner);
    const ids: number[] = [];
    for (let i = 0; i < 20; i++) {
      const pid = String(300000000 + i);
      ids.push(await createItem(d, owner, item({ name: `Item ${i}`, links: { homedepot: `https://www.homedepot.com/p/${pid}`, lowes: `https://www.lowes.com/pd/x/${1000000 + i}` } })));
    }
    const plan = await planRefresh(d, owner, "all");
    // Home Depot: 3 runs at once ($0.01 each to start); Lowe's: one run.
    expect(plan.byRetailer.find((r) => r.retailer === "homedepot")?.estimateMicros).toBe(3 * 10_000 + 20 * 3_000);
    const jobId = await startRefresh(d, owner, apify, "all");
    const hdRuns = [...apify.runs.values()].filter((r) => r.actor.includes("home-depot"));
    const lowesRuns = [...apify.runs.values()].filter((r) => r.actor.includes("lowes"));
    expect(hdRuns.map((r) => (r.input.itemIds as string[]).length)).toEqual([7, 7, 6]);
    expect(hdRuns.flatMap((r) => r.input.itemIds as string[]).sort()).toEqual(Array.from({ length: 20 }, (_, i) => String(300000000 + i)));
    expect(lowesRuns).toHaveLength(1);
    apify.finish("home-depot", Array.from({ length: 20 }, (_, i) => ({ item_id: String(300000000 + i), price: 1 + i })));
    apify.finish("lowes", []);
    const job = await getJob(d, owner, jobId, apify);
    expect(job).toMatchObject({ status: "done", ok: 20, failed: 20, queued: 0 });
    expect((await getItem(d, owner, ids[19])).links.find((l) => l.retailer === "homedepot")?.priceCents).toBe(2000);
  });

  it("waits and starts a run again when Apify is busy", async () => {
    const d = await db();
    const owner = await newCompany();
    await setupStores(owner);
    await createItem(d, owner, item({ links: { homedepot: HD } }));
    apify.memoryFull = 1;
    const jobId = await startRefresh(d, owner, apify, "all");
    expect(apify.runs.size).toBe(0);
    expect((await getJob(d, owner, jobId, apify)).runs[0].status).toBe("starting");
    // A few seconds later the next check starts it.
    await d.update(refreshRuns).set({ lastCheckedAt: new Date(Date.now() - 10_000) }).where(eq(refreshRuns.jobId, jobId));
    await getJob(d, owner, jobId, apify);
    expect(apify.runs.size).toBe(1);
    apify.finish("home-depot", [{ item_id: "312528776", price: 4 }]);
    await d.update(refreshRuns).set({ lastCheckedAt: null }).where(eq(refreshRuns.jobId, jobId));
    expect(await getJob(d, owner, jobId, apify)).toMatchObject({ status: "done", ok: 1 });
  });

  it("collects each run only once even when checked from several places", async () => {
    const d = await db();
    const owner = await newCompany();
    await setupStores(owner);
    await createItem(d, owner, item({ links: { homedepot: HD } }));
    const jobId = await startRefresh(d, owner, apify, "all");
    apify.finish("home-depot", [{ item_id: "312528776", price: 4 }]);
    const [run] = await d.select().from(refreshRuns).where(eq(refreshRuns.jobId, jobId));
    const results = await Promise.all([collectByApifyRunId(d, apify, run.apifyRunId!), collectByApifyRunId(d, apify, run.apifyRunId!), collectStaleRuns(d, apify, 0)]);
    expect(results.filter((r) => r === "collected").length + ((results[2] as Record<string, number>).collected ?? 0)).toBe(1);
    const rows = await d.select().from(lookups).where(eq(lookups.jobId, jobId));
    expect(rows.map((r) => r.status)).toEqual(["ok"]);
  });

  it("marks lookups failed when a store's run fails or can't start, so they're never billed", async () => {
    const d = await db();
    const owner = await newCompany();
    await setupStores(owner);
    await createItem(d, owner, item());
    apify.failStart.add("menards");
    const jobId = await startRefresh(d, owner, apify, "all");
    apify.finish("home-depot", [], "FAILED");
    apify.finish("lowes", [{ productId: "1000525943", price: 3.75 }]);
    const job = await getJob(d, owner, jobId, apify);
    expect(job).toMatchObject({ status: "done", ok: 1, failed: 2 });
  });

  it("enforces the monthly lookup limit and permissions, and only refreshes the caller's items", async () => {
    const d = await db();
    const owner = await newCompany();
    const other = await newCompany();
    await setupStores(owner);
    await setupStores(other);
    const mine = await createItem(d, owner, item());
    const theirs = await createItem(d, other, item());
    await setMonthlyLookupLimit(d, owner, 2);
    await expect(startRefresh(d, owner, apify, [mine])).rejects.toThrow(/monthly limit/);
    await setMonthlyLookupLimit(d, owner, 100);
    const viewer = await newMember(owner, "viewer");
    await expect(startRefresh(d, viewer, apify, [mine])).rejects.toThrow(/permission/);
    await expect(startRefresh(d, owner, apify, [theirs])).rejects.toThrow(/no store links|None of these/i);
    await expect(getJob(d, other, await startRefresh(d, owner, apify, [mine]))).rejects.toThrow(/not found/i);
  });
});

describe("spreadsheet import and export", () => {
  it("imports items with categories and links, updates by name, and exports them back", async () => {
    const { importCsv, exportCsv } = await import("@/server/import-export");
    const d = await db();
    const owner = await newCompany();
    const csv = [
      "Name,Unit,Category,Category Markup %,Labor,Cost Source,Home Depot URL,Lowes URL",
      `2x4 stud,ea,Lumber,25,$1.50,lowest,${HD},${LOWES}`,
      `"Drywall, 1/2 in",sheet,Drywall,30,,homedepot,https://www.homedepot.com/p/202530243,`,
      `Bad link,ea,Lumber,,,lowest,${LOWES},`,
    ].join("\n");
    const r1 = await importCsv(d, owner, csv);
    expect(r1).toMatchObject({ created: 2, updated: 0, categoriesCreated: 2 });
    expect(r1.errors[0]).toMatch(/Row 4/);
    const r2 = await importCsv(d, owner, "name,labor\n2x4 stud,2.00\n");
    expect(r2).toMatchObject({ created: 0, updated: 1 });
    const { listItems } = await import("@/server/items");
    const stud = (await listItems(d, owner)).find((i) => i.name === "2x4 stud")!;
    expect(stud).toMatchObject({ laborCents: 200, categoryName: "Lumber" });
    expect(stud.links).toHaveLength(2);
    await importCsv(d, owner, "name,labor_hours\n2x4 stud,0.25\n");
    const hourly = (await listItems(d, owner)).find((i) => i.name === "2x4 stud")!;
    expect(hourly).toMatchObject({ laborCents: 0, laborHoursX10000: 2500 });
    expect(await exportCsv(d, owner)).toMatch(/2x4 stud,ea,,,Lumber,,25,,,0\.25,/);
    const out = await exportCsv(d, owner);
    expect(out.split("\r\n")[0]).toMatch(/^name,unit,manufacturer,model_number,category/);
    expect(out).toContain('"Drywall, 1/2 in",sheet,,,Drywall,,30');
    const other = await newCompany();
    expect((await exportCsv(d, other)).trim().split("\r\n")).toHaveLength(1);
  });
});
