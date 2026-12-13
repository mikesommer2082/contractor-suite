import { describe, it, expect, beforeAll } from "vitest";
import { db, newCompany, newMember } from "./helpers";
import type { TenantContext } from "@/server/context";
import { createCustomer, getCustomer, listCustomers, updateCustomer, deleteCustomer, customerEstimates } from "@/server/customers";
import { createEstimate, getEstimate, saveEstimate, listEstimates, deleteEstimate, duplicateEstimate, type EstimateInput } from "@/server/estimates";
import { saveCompanyProfile } from "@/server/company";
import { createItem } from "@/server/items";
import { estimateTotals, parseQty } from "@/lib/estimate";

const cust = { name: "Jane Smith", phone: "740-555-0100", cellPhone: "", email: "jane@example.com", address: "1 Main St, Lancaster OH", notes: "" };

function input(over: Partial<EstimateInput> = {}): EstimateInput {
  return {
    customerId: null, jobName: "Deck", jobAddress: "", estimateDate: "2026-12-12", status: "draft", taxBp: 725, laborRateCents: 6500, notes: "", lines: [], ...over,
  };
}

describe("estimate math", () => {
  it("taxes materials only, prices labor hours at the estimate rate, and subtotals sections", () => {
    const lines = [
      { kind: "section" as const, qtyX1000: 0, materialCents: 0, costCents: null, laborCents: 0, laborHoursX10000: null },
      { kind: "item" as const, qtyX1000: 10000, materialCents: 469, costCents: 375, laborCents: 150, laborHoursX10000: null },
      { kind: "item" as const, qtyX1000: 2000, materialCents: 10000, costCents: 8000, laborCents: 0, laborHoursX10000: 15000 },
      { kind: "section" as const, qtyX1000: 0, materialCents: 0, costCents: null, laborCents: 0, laborHoursX10000: null },
      { kind: "custom" as const, qtyX1000: 1000, materialCents: -5000, costCents: null, laborCents: 0, laborHoursX10000: null },
    ];
    const t = estimateTotals(lines, 725, 6500);
    // materials 46.90 + 200.00 - 50.00; labor 15.00 + 2 × 1.5 h × 65 = 195.00
    expect(t).toMatchObject({ materials: 19690, labor: 21000, tax: 1428, total: 19690 + 21000 + 1428, hasHoursWithoutRate: false });
    expect(t.sectionTotals.get(0)).toBe(4690 + 1500 + 20000 + 19500);
    expect(t.sectionTotals.get(3)).toBe(-5000);
    expect(estimateTotals(lines, 0, null).hasHoursWithoutRate).toBe(true);
    expect(parseQty("1.5")).toBe(1500);
    expect(() => parseQty("x")).toThrow();
  });
});

describe("customers and estimates", () => {
  let a: TenantContext, b: TenantContext;
  beforeAll(async () => {
    a = await newCompany("Est A");
    b = await newCompany("Est B");
  });

  it("numbers estimates from 1001 with the company's defaults", async () => {
    const d = await db();
    await saveCompanyProfile(d, a, { address: "2 Shop Rd", phone: "740-555-0199", email: "", defaultTaxBp: 725, defaultLaborRateCents: 6500, estimateTerms: "Valid 30 days." });
    const e1 = await createEstimate(d, a);
    const e2 = await createEstimate(d, a);
    const one = await getEstimate(d, a, e1);
    expect(one.estimate).toMatchObject({ number: 1001, taxBp: 725, laborRateCents: 6500, notes: "Valid 30 days.", status: "draft" });
    expect((await getEstimate(d, a, e2)).estimate.number).toBe(1002);
    expect((await getEstimate(d, b, await createEstimate(d, b))).estimate.number).toBe(1001);
  });

  it("saves lines, creates a new customer from the estimate, and lists it", async () => {
    const d = await db();
    const itemId = await createItem(d, a, { name: "2x4 stud", unit: "ea", categoryId: null, markupBpOverride: null, laborCents: 0, costSource: "manual", manualCostCents: 375, notes: "", links: {} });
    const id = await createEstimate(d, a);
    const { customerId } = await saveEstimate(d, a, id, input({
      newCustomer: cust,
      lines: [
        { kind: "section", itemId: null, description: "Framing", unit: "", qtyX1000: 0, materialCents: 0, costCents: null, laborCents: 0, laborHoursX10000: null },
        { kind: "item", itemId, description: "2x4 stud", unit: "ea", qtyX1000: 20000, materialCents: 469, costCents: 375, laborCents: 0, laborHoursX10000: 1000 },
        { kind: "custom", itemId: null, description: "Dumpster", unit: "ea", qtyX1000: 1000, materialCents: 35000, costCents: null, laborCents: 0, laborHoursX10000: null },
      ],
    }));
    expect(customerId).toBeTruthy();
    const got = await getEstimate(d, a, id);
    expect(got.customer?.name).toBe("Jane Smith");
    expect(got.lines.map((l) => l.description)).toEqual(["Framing", "2x4 stud", "Dumpster"]);
    // materials 93.80 + 350.00, labor 20 × 0.1 h × 65 = 130.00, tax 7.25% of materials
    expect(got.totals).toMatchObject({ materials: 44380, labor: 13000, tax: 3218 });
    expect((await customerEstimates(d, a, customerId!)).map((e) => e.id)).toEqual([id]);
    const list = await listEstimates(d, a, { search: "Jane" });
    expect(list[0]).toMatchObject({ id, customerName: "Jane Smith", total: 44380 + 13000 + 3218 });
    const copy = await duplicateEstimate(d, a, id);
    expect((await getEstimate(d, a, copy)).lines).toHaveLength(3);
  });

  it("rejects bad input", async () => {
    const d = await db();
    const id = await createEstimate(d, a);
    await expect(saveEstimate(d, a, id, input({ taxBp: 99999 }))).rejects.toThrow(/tax/i);
    await expect(saveEstimate(d, a, id, input({ lines: [{ kind: "custom", itemId: null, description: " ", unit: "", qtyX1000: 1000, materialCents: 1, costCents: null, laborCents: 0, laborHoursX10000: null }] }))).rejects.toThrow(/description/);
    await expect(createCustomer(d, a, { ...cust, name: "" })).rejects.toThrow(/name/);
  });

  it("keeps each company's customers and estimates apart", async () => {
    const d = await db();
    const bCust = await createCustomer(d, b, cust);
    const bEst = await createEstimate(d, b, { customerId: bCust });
    const bItem = await createItem(d, b, { name: "B item", unit: "ea", categoryId: null, markupBpOverride: null, laborCents: 0, costSource: "manual", manualCostCents: 100, notes: "", links: {} });
    await expect(getCustomer(d, a, bCust)).rejects.toThrow(/not found/i);
    await expect(updateCustomer(d, a, bCust, cust)).rejects.toThrow(/not found/i);
    await expect(deleteCustomer(d, a, bCust)).rejects.toThrow(/not found/i);
    await expect(getEstimate(d, a, bEst)).rejects.toThrow(/not found/i);
    await expect(saveEstimate(d, a, bEst, input())).rejects.toThrow(/not found/i);
    await expect(deleteEstimate(d, a, bEst)).rejects.toThrow(/not found/i);
    await expect(createEstimate(d, a, { customerId: bCust })).rejects.toThrow(/customer/i);
    const mine = await createEstimate(d, a);
    await expect(saveEstimate(d, a, mine, input({ customerId: bCust }))).rejects.toThrow(/customer/i);
    // Another company's item id is dropped from the line, not linked.
    await saveEstimate(d, a, mine, input({ lines: [{ kind: "item", itemId: bItem, description: "x", unit: "ea", qtyX1000: 1000, materialCents: 1, costCents: 1, laborCents: 0, laborHoursX10000: null }] }));
    expect((await getEstimate(d, a, mine)).lines[0].itemId).toBeNull();
    expect((await listCustomers(d, a)).some((c) => c.id === bCust)).toBe(false);
    expect((await listEstimates(d, a)).some((e) => e.id === bEst)).toBe(false);
  });

  it("lets viewers look but not change", async () => {
    const d = await db();
    const viewer = await newMember(a, "viewer");
    const id = await createEstimate(d, a);
    await expect(getEstimate(d, viewer, id)).resolves.toBeTruthy();
    await expect(saveEstimate(d, viewer, id, input())).rejects.toThrow(/permission/);
    await expect(createEstimate(d, viewer)).rejects.toThrow(/permission/);
    await expect(createCustomer(d, viewer, cust)).rejects.toThrow(/permission/);
  });
});
