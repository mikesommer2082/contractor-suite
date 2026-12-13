// Estimate math. Money in cents, quantity in thousandths, hours in ten-thousandths.
//  line materials = qty × material price
//  line labor     = qty × (labor dollars + labor hours × the estimate's labor rate)
//  tax            = materials × tax rate (labor is never taxed)

export type LineForMath = {
  kind: "item" | "custom" | "section" | "assembly";
  qtyX1000: number;
  materialCents: number;
  costCents: number | null;
  laborCents: number;
  laborHoursX10000: number | null;
};

export function unitLaborCents(line: Pick<LineForMath, "laborCents" | "laborHoursX10000">, laborRateCents: number | null): number {
  const hours = line.laborHoursX10000 ?? 0;
  return line.laborCents + Math.round((hours * (laborRateCents ?? 0)) / 10000);
}

export function lineTotals(line: LineForMath, laborRateCents: number | null) {
  if (line.kind === "section") return { materials: 0, labor: 0, cost: 0, hoursX10000: 0, total: 0 };
  const q = line.qtyX1000;
  const materials = Math.round((q * line.materialCents) / 1000);
  const labor = Math.round((q * unitLaborCents(line, laborRateCents)) / 1000);
  const cost = Math.round((q * (line.costCents ?? line.materialCents)) / 1000);
  const hoursX10000 = Math.round((q * (line.laborHoursX10000 ?? 0)) / 1000);
  return { materials, labor, cost, hoursX10000, total: materials + labor };
}

export function estimateTotals(lines: LineForMath[], taxBp: number, laborRateCents: number | null) {
  let materials = 0, labor = 0, cost = 0, hoursX10000 = 0;
  // Subtotal for each section heading: the lines after it, up to the next heading.
  const sectionTotals = new Map<number, number>();
  let section: number | null = null;
  lines.forEach((l, i) => {
    if (l.kind === "section") {
      section = i;
      sectionTotals.set(i, 0);
      return;
    }
    const t = lineTotals(l, laborRateCents);
    materials += t.materials;
    labor += t.labor;
    cost += t.cost;
    hoursX10000 += t.hoursX10000;
    if (section !== null) sectionTotals.set(section, (sectionTotals.get(section) ?? 0) + t.total);
  });
  const tax = Math.round((materials * taxBp) / 10000);
  const hasHoursWithoutRate = !laborRateCents && lines.some((l) => l.kind !== "section" && (l.laborHoursX10000 ?? 0) > 0 && l.qtyX1000 > 0);
  return {
    materials,
    labor,
    tax,
    total: materials + labor + tax,
    cost,
    markupEarned: materials - cost,
    hoursX10000,
    sectionTotals,
    hasHoursWithoutRate,
  };
}

export function formatQty(x1000: number): string {
  return String(Number((x1000 / 1000).toFixed(3)));
}

// "1.5" / "12" -> thousandths. Throws on nonsense.
export function parseQty(input: string): number {
  const s = input.replace(/[,\s]/g, "");
  if (s === "") return 0;
  if (!/^\d*(\.\d{0,3})?$/.test(s) || s === ".") throw new Error(`"${input}" is not a quantity.`);
  return Math.round(Number(s) * 1000);
}

export const STATUS_LABEL = { draft: "Draft", sent: "Sent", accepted: "Accepted", declined: "Declined" } as const;
