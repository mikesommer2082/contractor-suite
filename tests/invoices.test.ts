import { describe, it, expect } from "vitest";
import { db, newCompany, newMember } from "./helpers";
import { createEstimate, saveEstimate } from "@/server/estimates";
import { createCustomer } from "@/server/customers";
import { saveCompanyProfile } from "@/server/company";
import {
  createInvoice, deleteInvoice, emailInvoice, getInvoice, getPublicInvoice, listInvoices, markInvoiceSent, resetInvoiceLink, saveInvoice, type InvoiceInput,
} from "@/server/invoices";

const line = (description: string, over: Record<string, unknown> = {}) => ({
  kind: "custom" as const, itemId: null, assemblyId: null, description, unit: "ea", qtyX1000: 1000, materialCents: 10000, costCents: 8000, laborCents: 0, laborHoursX10000: null, changePosition: null as number | null, ...over,
});

function input(over: Partial<InvoiceInput> = {}): InvoiceInput {
  return {
    customerId: null, projectName: "Deck", projectAddress: "1 Main St", projectDetails: "Build 12x16 deck", invoiceDate: "2026-12-14", dueDate: "2027-01-13",
    status: "draft", taxBp: 1000, laborRateCents: 6000, amountPaidCents: 0, terms: "Net 30", notes: "", lines: [], changes: [], ...over,
  };
}

describe("invoices", () => {
  it("starts from an estimate, adds change orders, and totals everything", async () => {
    const d = await db();
    const ctx = await newCompany("Inv Co");
    await saveCompanyProfile(d, ctx, { address: "", phone: "", email: "shop@example.com", defaultTaxBp: 725, defaultLaborRateCents: 6500, estimateTerms: "", invoiceTerms: "Pay in 15 days", invoiceDueDays: 15 });
    const cust = await createCustomer(d, ctx, { name: "Jane", phone: "", cellPhone: "740-555-0100", email: "jane@example.com", address: "", notes: "" });
    const est = await createEstimate(d, ctx, { customerId: cust });
    await saveEstimate(d, ctx, est, {
      customerId: cust, jobName: "Back deck", jobAddress: "9 Oak", estimateDate: "2026-12-01", status: "accepted", taxBp: 725, laborRateCents: 6500, notes: "",
      lines: [{ ...line("Lumber"), changePosition: undefined } as never, { ...line("Install", { materialCents: 0, laborHoursX10000: 100000 }) } as never],
    });
    const id = await createInvoice(d, ctx, { estimateId: est });
    let inv = await getInvoice(d, ctx, id);
    expect(inv.invoice).toMatchObject({ number: 1001, customerId: cust, projectName: "Back deck", terms: "Pay in 15 days", taxBp: 725, status: "draft" });
    expect(inv.invoice.dueDate).not.toBeNull();
    expect(inv.lines.map((l) => l.description)).toEqual(["Lumber", "Install"]);
    // Original 100 + 10 hr x 65 = 750; then a change order (200) and an addition (50 + 1 hr).
    await saveInvoice(d, ctx, id, input({
      customerId: cust, taxBp: 725, laborRateCents: 6500, amountPaidCents: 30000,
      changes: [
        { kind: "change_order", title: "Composite boards instead of wood", description: "Customer asked on 12/5 to switch.\nAdds $200.", changeDate: "2026-12-05", approvedBy: "Signed by Jane" },
        { kind: "addition", title: "Step light", description: "", changeDate: "", approvedBy: "" },
      ],
      lines: [
        line("Lumber"), line("Install", { materialCents: 0, laborHoursX10000: 100000 }),
        line("Composite upgrade", { materialCents: 20000, changePosition: 0 }),
        line("Light", { materialCents: 5000, laborHoursX10000: 10000, changePosition: 1 }),
      ],
    }));
    inv = await getInvoice(d, ctx, id);
    expect(inv.changes.map((c) => c.title)).toEqual(["Composite boards instead of wood", "Step light"]);
    expect(inv.totals).toMatchObject({ materials: 35000, labor: 71500, tax: 2538, total: 109038, paid: 30000, balance: 79038, changesTotal: 31500 });
    expect(inv.totals.original.subtotal).toBe(75000);
    expect(inv.totals.changes.map((c) => c.subtotal)).toEqual([20000, 11500]);
    await expect(saveInvoice(d, ctx, id, input({ lines: [line("x", { changePosition: 3 })] }))).rejects.toThrow(/doesn't exist/);
    await expect(saveInvoice(d, ctx, id, input({ changes: [{ kind: "change_order", title: " ", description: "", changeDate: "", approvedBy: "" }] }))).rejects.toThrow(/title/);

    // The customer link shows it without costs; a new link replaces the old one.
    const pub = await getPublicInvoice(d, inv.invoice.publicToken);
    expect(pub?.company.name).toBe("Inv Co");
    expect(pub?.lines.every((l) => l.costCents === null)).toBe(true);
    expect(pub?.totals.balance).toBe(79038);
    await resetInvoiceLink(d, ctx, id);
    expect(await getPublicInvoice(d, inv.invoice.publicToken)).toBeNull();
    expect(await getPublicInvoice(d, "short")).toBeNull();

    // Sending marks a draft as sent (mail isn't set up in tests, so nothing goes out).
    await expect(emailInvoice(d, ctx, id, { to: "not an email", message: "" })).rejects.toThrow(/valid email/);
    expect(await emailInvoice(d, ctx, id, { to: "jane@example.com", message: "Thanks!" })).toBe(false);
    await markInvoiceSent(d, ctx, id);
    expect((await getInvoice(d, ctx, id)).invoice.status).toBe("sent");

    const second = await createInvoice(d, ctx, { customerId: cust });
    expect((await getInvoice(d, ctx, second)).invoice.number).toBe(1002);
    expect((await listInvoices(d, ctx, { customerId: cust })).map((i) => i.number)).toEqual([1002, 1001]);
    expect((await listInvoices(d, ctx, { search: "deck" })).map((i) => i.balance)).toEqual([79038]);
  });

  it("keeps companies apart and respects roles", async () => {
    const d = await db();
    const a = await newCompany("Inv A");
    const b = await newCompany("Inv B");
    const id = await createInvoice(d, a);
    await expect(getInvoice(d, b, id)).rejects.toThrow(/not found/);
    await expect(saveInvoice(d, b, id, input())).rejects.toThrow(/not found/);
    await expect(deleteInvoice(d, b, id)).rejects.toThrow(/not found/);
    await expect(resetInvoiceLink(d, b, id)).rejects.toThrow(/not found/);
    expect(await listInvoices(d, b)).toEqual([]);
    const custB = await createCustomer(d, b, { name: "Bob", phone: "", cellPhone: "", email: "", address: "", notes: "" });
    await expect(saveInvoice(d, a, id, input({ customerId: custB }))).rejects.toThrow(/customer/);
    const viewer = await newMember(a, "viewer");
    await expect(createInvoice(d, viewer)).rejects.toThrow();
    await expect(saveInvoice(d, viewer, id, input())).rejects.toThrow();
    expect((await getInvoice(d, viewer, id)).invoice.number).toBe(1001);
    await deleteInvoice(d, a, id);
    expect(await listInvoices(d, a)).toEqual([]);
  });
});
