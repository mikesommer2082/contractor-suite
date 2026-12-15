// Subscription prices (Michael, 2026-12-15). Change them here; the Stripe prices are
// created or replaced to match the next time someone subscribes.

export const PLAN = {
  monthlyCents: 6900, // includes 1 user
  yearlyCents: 69000, // 2 months free
  extraUserMonthlyCents: 1500,
  extraUserYearlyCents: 15000,
  includedUsers: 1,
  includedLookups: 300, // per calendar month
  lookupCents: 2, // each lookup over the included amount
  defaultOverageCapCents: 2000, // most extra-lookup charges per month, unless the owner changes it
  trialDays: 14,
  trialLookups: 100,
  pastDueGraceDays: 7, // days after a failed payment before the account goes read-only
} as const;

export type BillingInterval = "month" | "year";

// The monthly lookup limit that matches the default overage cap: 300 + $20 / 2¢ = 1,300.
export const DEFAULT_MONTHLY_LOOKUP_LIMIT = PLAN.includedLookups + PLAN.defaultOverageCapCents / PLAN.lookupCents;

export function seatCount(users: number) {
  return Math.max(0, users - PLAN.includedUsers);
}

// What a company pays per billing period before lookup charges, in cents.
export function planPriceCents(interval: BillingInterval, users: number) {
  return interval === "year"
    ? PLAN.yearlyCents + seatCount(users) * PLAN.extraUserYearlyCents
    : PLAN.monthlyCents + seatCount(users) * PLAN.extraUserMonthlyCents;
}

export function overageCents(lookups: number) {
  return Math.max(0, lookups - PLAN.includedLookups) * PLAN.lookupCents;
}
