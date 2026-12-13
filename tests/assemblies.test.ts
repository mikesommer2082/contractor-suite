import { describe, it, expect } from "vitest";
import { db, newCompany, newMember } from "./helpers";
import { createItem, deleteItem, type ItemInput } from "@/server/items";
import { createAssembly, deleteAssembly, duplicateAssembly, getAssembly, listAssemblies, updateAssembly } from "@/server/assemblies";
import { createEstimate, getEstimate, saveEstimate } from "@/server/estimates";

const item = (name: string, cents: number, over: Partial<ItemInput> = {}): ItemInput => ({
  name, unit: "ea", categoryId: null, markupBpOverride: 2500, laborCents: 0, costSource: "manual", manualCostCents: cents, notes: "", links: {}, ...over,
});

describe("assemblies", () => {
  it("prices from items plus extra labor, and stays current", async () => {
    const d = await db();
    const ctx = await newCompany("Asm Co");
    const stud = await createItem(d, ctx, item("2x4 stud", 400)); // sells 5.00
    const drywall = await createItem(d, ctx, item("Drywall 4x8", 1200, { laborCents: 500 })); // sells 15.00 + 5.00 labor
    const screws = await createItem(d, ctx, item("Screws", 8, { laborHoursX10000: 100 })); // sells 0.10 + 0.01 hr
    const id = await createAssembly(d, ctx, {
      name: "Wall, per ft", unit: "ft", laborCents: 0, laborHoursX10000: 2500, notes: "",
      components: [{ itemId: stud, qtyX1000: 1000 }, { itemId: drywall, qtyX1000: 500 }, { itemId: screws, qtyX1000: 20000 }],
    });
    let a = await getAssembly(d, ctx, id);
    expect(a.components.map((c) => c.name)).toEqual(["2x4 stud", "Drywall 4x8", "Screws"]);
    // materials 5.00 + 7.50 + 2.00; cost 4.00 + 6.00 + 1.60; labor 2.50; hours 0.25 + 20 x 0.01
    expect(a.price).toEqual({ materialCents: 1450, costCents: 1160, laborCents: 250, laborHoursX10000: 4500, unpriced: 0 });

    await updateAssembly(d, ctx, id, { name: "Wall, per ft", unit: "ft", laborCents: 300, laborHoursX10000: null, notes: "", components: [{ itemId: stud, qtyX1000: 2000 }] });
    a = await getAssembly(d, ctx, id);
    expect(a.price).toEqual({ materialCents: 1000, costCents: 800, laborCents: 300, laborHoursX10000: null, unpriced: 0 });

    const copy = await duplicateAssembly(d, ctx, id);
    expect((await getAssembly(d, ctx, copy)).name).toBe("Wall, per ft (copy)");
    // Deleting an item takes it out of assemblies.
    await deleteItem(d, ctx, stud);
    expect((await getAssembly(d, ctx, id)).components).toEqual([]);
    await deleteAssembly(d, ctx, copy);
    expect((await listAssemblies(d, ctx)).map((x) => x.id)).toEqual([id]);
  });

  it("checks input, roles and company", async () => {
    const d = await db();
    const a = await newCompany("Asm A");
    const b = await newCompany("Asm B");
    const itA = await createItem(d, a, item("Nails", 500));
    const base = { name: "X", unit: "ea", laborCents: 0, laborHoursX10000: null, notes: "" };
    await expect(createAssembly(d, a, { ...base, name: " " , components: [] })).rejects.toThrow(/name/);
    await expect(createAssembly(d, a, { ...base, components: [{ itemId: itA, qtyX1000: 0 }] })).rejects.toThrow(/quantity/);
    // Company B can't use A's items or see A's assemblies.
    await expect(createAssembly(d, b, { ...base, components: [{ itemId: itA, qtyX1000: 1000 }] })).rejects.toThrow(/no longer/);
    const asmA = await createAssembly(d, a, { ...base, components: [{ itemId: itA, qtyX1000: 1000 }] });
    expect(await listAssemblies(d, b)).toEqual([]);
    await expect(getAssembly(d, b, asmA)).rejects.toThrow(/not found/);
    await expect(updateAssembly(d, b, asmA, { ...base, components: [] })).rejects.toThrow(/not found/);
    await expect(deleteAssembly(d, b, asmA)).rejects.toThrow(/not found/);
    const viewer = await newMember(a, "viewer");
    await expect(createAssembly(d, viewer, { ...base, components: [] })).rejects.toThrow();

    // Estimate lines keep the assembly link only for the company's own assemblies.
    const line = { kind: "assembly" as const, itemId: null, assemblyId: asmA, description: "X", unit: "ea", qtyX1000: 2000, materialCents: 625, costCents: 500, laborCents: 0, laborHoursX10000: null };
    const est = { customerId: null, jobName: "", jobAddress: "", estimateDate: "2026-12-13", status: "draft", taxBp: 0, laborRateCents: null, notes: "" };
    const ea = await createEstimate(d, a);
    await saveEstimate(d, a, ea, { ...est, lines: [line] });
    const got = await getEstimate(d, a, ea);
    expect(got.lines[0]).toMatchObject({ kind: "assembly", assemblyId: asmA, qtyX1000: 2000 });
    expect(got.totals.materials).toBe(1250);
    const eb = await createEstimate(d, b);
    await saveEstimate(d, b, eb, { ...est, lines: [line] });
    expect((await getEstimate(d, b, eb)).lines[0].assemblyId).toBeNull();
    // Deleting the assembly keeps the estimate line.
    await deleteAssembly(d, a, asmA);
    expect((await getEstimate(d, a, ea)).lines[0]).toMatchObject({ kind: "assembly", assemblyId: null, materialCents: 625 });
  });
});
