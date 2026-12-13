import type { CostSource, Retailer } from "@/db/schema";

// The pricing rules from the PC app:
//  cost  = lowest store price, a chosen store's price, or a manual cost
//  sell  = cost marked up by the item's override, else its category's markup
//  total = sell + labor (labor is not marked up)
//  labor is dollars per unit, or hours per unit priced later at the estimate's labor rate

export type StorePrices = Partial<Record<Retailer, number | null>>;

export function itemCost(
  source: CostSource,
  prices: StorePrices,
  manualCents: number | null,
): { cents: number | null; from: Retailer | "manual" | null } {
  if (source === "manual") return { cents: manualCents, from: manualCents === null ? null : "manual" };
  if (source !== "lowest") {
    const p = prices[source];
    return p === null || p === undefined ? { cents: null, from: null } : { cents: p, from: source };
  }
  let best: { cents: number; from: Retailer } | null = null;
  for (const [r, p] of Object.entries(prices) as [Retailer, number | null | undefined][]) {
    if (p !== null && p !== undefined && (best === null || p < best.cents)) best = { cents: p, from: r };
  }
  return best ?? { cents: null, from: null };
}

export function effectiveMarkupBp(overrideBp: number | null, categoryBp: number | null): number {
  return overrideBp ?? categoryBp ?? 0;
}

export function sellCents(costCents: number | null, markupBp: number): number | null {
  if (costCents === null) return null;
  return Math.round((costCents * (10000 + markupBp)) / 10000);
}

export function priceItem(input: {
  costSource: CostSource;
  prices: StorePrices;
  manualCostCents: number | null;
  markupBpOverride: number | null;
  categoryMarkupBp: number | null;
  laborCents: number;
  laborHoursX10000?: number | null;
  laborRateCents?: number | null;
}) {
  const hours = input.laborHoursX10000 ?? null;
  // Hours become dollars only when a labor rate is known (in an estimate).
  const laborCents =
    hours === null ? input.laborCents : input.laborRateCents == null ? 0 : Math.round((hours * input.laborRateCents) / 10000);
  const cost = itemCost(input.costSource, input.prices, input.manualCostCents);
  const markupBp = effectiveMarkupBp(input.markupBpOverride, input.categoryMarkupBp);
  const sell = sellCents(cost.cents, markupBp);
  return {
    costCents: cost.cents,
    costFrom: cost.from,
    markupBp,
    sellCents: sell,
    laborCents,
    laborHoursX10000: hours,
    totalCents: sell === null ? (laborCents ? laborCents : null) : sell + laborCents,
  };
}
