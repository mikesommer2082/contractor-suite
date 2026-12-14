import { describe, it, expect } from "vitest";
import { db, newCompany } from "./helpers";
import { createCategory, deleteCategory, listCategories, updateCategory } from "@/server/categories";
import { createItem, listItems } from "@/server/items";
import { exportCsv, importCsv } from "@/server/import-export";

const item = (name: string, categoryId: number | null) => ({ name, unit: "ea", categoryId, markupBpOverride: null, laborCents: 0, costSource: "manual", manualCostCents: 1000, notes: "", links: {} });

describe("sub-categories", () => {
  it("orders, labels and marks up items by main and sub-category", async () => {
    const d = await db();
    const ctx = await newCompany("Sub Co");
    const hardware = await createCategory(d, ctx, { name: "Hardware", markupBp: 3000, position: 2 });
    const lumber = await createCategory(d, ctx, { name: "Lumber", markupBp: 2500, position: 1 });
    const studs = await createCategory(d, ctx, { name: "Studs", markupBp: null, parentId: lumber, position: 1 });
    const sheet = await createCategory(d, ctx, { name: "Sheet goods", markupBp: 1500, parentId: lumber, position: 2 });
    const cats = await listCategories(d, ctx);
    expect(cats.map((c) => c.label)).toEqual(["Lumber", "Lumber › Studs", "Lumber › Sheet goods", "Hardware"]);
    expect(cats.find((c) => c.id === studs)).toMatchObject({ markupBp: 2500, inheritMarkup: true });

    await createItem(d, ctx, item("Nails", hardware));
    await createItem(d, ctx, item("OSB", sheet));
    await createItem(d, ctx, item("2x4", studs));
    await createItem(d, ctx, item("Misc", null));
    const list = await listItems(d, ctx);
    expect(list.map((i) => i.name)).toEqual(["2x4", "OSB", "Nails", "Misc"]);
    expect(list.map((i) => i.priced.sellCents)).toEqual([1250, 1150, 1300, 1000]);
    expect((await listItems(d, ctx, { categoryId: lumber })).map((i) => i.name)).toEqual(["2x4", "OSB"]);

    // Changing the main markup flows to sub-categories that use it.
    await updateCategory(d, ctx, lumber, { name: "Lumber", markupBp: 4000, position: 1 });
    expect((await listItems(d, ctx, { categoryId: studs }))[0].priced.sellCents).toBe(1400);

    await expect(createCategory(d, ctx, { name: "Deep", markupBp: 0, parentId: studs })).rejects.toThrow(/one level/);
    await expect(updateCategory(d, ctx, lumber, { name: "Lumber", markupBp: 0, parentId: hardware })).rejects.toThrow(/sub-categories/);
    await expect(createCategory(d, ctx, { name: "studs", markupBp: 0, parentId: lumber })).rejects.toThrow(/already/);
    await expect(createCategory(d, ctx, { name: "lumber", markupBp: 0 })).rejects.toThrow(/already/);
    // Same sub-category name under a different main category is fine.
    await createCategory(d, ctx, { name: "Studs", markupBp: 0, parentId: hardware });

    const csv = await exportCsv(d, ctx);
    expect(csv).toContain("2x4,ea,,,Lumber,Studs,40");
    // Deleting a sub-category moves its items up to the main category.
    await deleteCategory(d, ctx, studs);
    expect((await listItems(d, ctx)).find((i) => i.name === "2x4")?.categoryName).toBe("Lumber");
  });

  it("imports a subcategory column", async () => {
    const d = await db();
    const ctx = await newCompany("Sub Import");
    const r = await importCsv(d, ctx, "name,category,subcategory,category markup %\n2x4,Lumber,Studs,\nOSB,Lumber,Sheet goods,15\n");
    expect(r).toMatchObject({ created: 2, categoriesCreated: 3 });
    expect((await listItems(d, ctx)).map((i) => i.categoryName)).toEqual(["Lumber › Sheet goods", "Lumber › Studs"]);
  });
});
