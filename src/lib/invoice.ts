// Invoice math, on top of the estimate math. An invoice has the original work
// (lines with changePosition null) and change orders / additions, each with its
// own lines. Tax is on materials only, across everything; payments come off the end.

import { estimateTotals, type LineForMath } from "./estimate";

export type InvoiceLineForMath = LineForMath & { changePosition: number | null };

export const CHANGE_LABEL = { change_order: "Change order", addition: "Addition" } as const;
export const INVOICE_STATUS_LABEL = { draft: "Draft", sent: "Sent", paid: "Paid", void: "Void" } as const;

export function invoiceTotals(lines: InvoiceLineForMath[], changeCount: number, taxBp: number, laborRateCents: number | null, amountPaidCents: number) {
  const group = (pos: number | null) => lines.filter((l) => l.changePosition === pos);
  const original = estimateTotals(group(null), 0, laborRateCents);
  const changes = Array.from({ length: changeCount }, (_, i) => estimateTotals(group(i), 0, laborRateCents));
  const all = estimateTotals(lines, taxBp, laborRateCents);
  return {
    // Each group's subtotal (before tax) and its section subtotals.
    original: { subtotal: original.total, sectionTotals: original.sectionTotals },
    changes: changes.map((c) => ({ subtotal: c.total, sectionTotals: c.sectionTotals })),
    changesTotal: changes.reduce((a, c) => a + c.total, 0),
    materials: all.materials,
    labor: all.labor,
    tax: all.tax,
    total: all.total,
    cost: all.cost,
    hoursX10000: all.hoursX10000,
    hasHoursWithoutRate: all.hasHoursWithoutRate,
    paid: amountPaidCents,
    balance: all.total - amountPaidCents,
  };
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function longDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}
