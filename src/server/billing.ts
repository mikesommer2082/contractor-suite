import { and, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { billingOverages, companies, lookups, memberships, users } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { UserError } from "./errors";
import { overageCents, PLAN, seatCount, type BillingInterval } from "@/lib/plans";

// Subscriptions and the paywall.
//
// Billing is off until BILLING_ENABLED=1, so nothing locks before Stripe is set up.
// Companies listed in BILLING_FREE_COMPANY_IDS (e.g. "1,7") never pay.
// When a trial ends without a subscription, or a payment has failed for more than
// PLAN.pastDueGraceDays, the company becomes read-only: people can view and print
// everything, but can't change anything or refresh prices. Nothing is deleted.

export function billingEnabled() {
  return process.env.BILLING_ENABLED === "1";
}

function freeCompanyIds(): Set<number> {
  return new Set((process.env.BILLING_FREE_COMPANY_IDS ?? "").split(/[\s,]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0));
}

// ---------- The Stripe calls this module needs (the real one is in ./stripe.ts) ----------

export type SubscriptionInfo = {
  id: string;
  status: string;
  customerId: string;
  companyId: number | null;
  interval: BillingInterval;
  currentPeriodEnd: Date | null;
};

export interface BillingApi {
  createCustomer(input: { companyId: number; name: string; email: string | null }): Promise<string>;
  createCheckout(input: { customerId: string; companyId: number; interval: BillingInterval; seats: number; successUrl: string; cancelUrl: string }): Promise<string>;
  createPortal(input: { customerId: string; returnUrl: string }): Promise<string>;
  getSubscription(id: string): Promise<SubscriptionInfo>;
  // Sets the number of extra users on a subscription (0 removes them).
  setSeats(subscriptionId: string, seats: number): Promise<void>;
  // Adds a one-off charge. standalone: bill it right away; otherwise it rides on the next subscription invoice.
  addCharge(input: { customerId: string; cents: number; description: string; standalone: boolean }): Promise<string>;
}

// ---------- State ----------

const LIVE = ["active", "trialing"];
const LOCKED_STATUSES = ["canceled", "unpaid", "incomplete", "incomplete_expired", "paused"];

export type BillingState = {
  enabled: boolean;
  free: boolean;
  status: string;
  locked: boolean;
  lockReason: string | null;
  onTrial: boolean;
  trialEndsAt: Date;
  trialDaysLeft: number;
  pastDue: boolean;
  graceEndsAt: Date | null;
  subscribed: boolean;
  interval: BillingInterval | null;
  currentPeriodEnd: Date | null;
  hasCustomer: boolean;
};

type CompanyRow = typeof companies.$inferSelect;

export function trialEnd(c: Pick<CompanyRow, "trialEndsAt" | "createdAt">): Date {
  return c.trialEndsAt ?? new Date(c.createdAt.getTime() + PLAN.trialDays * 86_400_000);
}

export function billingStateFor(c: CompanyRow, now = new Date()): BillingState {
  const enabled = billingEnabled();
  const free = c.subscriptionStatus === "free" || freeCompanyIds().has(c.id);
  const trialEndsAt = trialEnd(c);
  const onTrial = c.subscriptionStatus === "trial";
  const pastDue = c.subscriptionStatus === "past_due";
  const graceEndsAt = pastDue ? new Date((c.pastDueSince ?? now).getTime() + PLAN.pastDueGraceDays * 86_400_000) : null;
  let lockReason: string | null = null;
  if (enabled && !free) {
    if (onTrial && now >= trialEndsAt) lockReason = "Your free trial has ended.";
    else if (pastDue && graceEndsAt && now >= graceEndsAt) lockReason = "Your last payment didn't go through.";
    else if (LOCKED_STATUSES.includes(c.subscriptionStatus)) lockReason = c.subscriptionStatus === "canceled" ? "Your subscription was canceled." : "Your subscription isn't active.";
  }
  return {
    enabled, free, status: c.subscriptionStatus, locked: lockReason !== null, lockReason,
    onTrial, trialEndsAt, trialDaysLeft: Math.max(0, Math.ceil((trialEndsAt.getTime() - now.getTime()) / 86_400_000)),
    pastDue, graceEndsAt,
    subscribed: Boolean(c.stripeSubscriptionId) && (LIVE.includes(c.subscriptionStatus) || pastDue),
    interval: c.billingInterval === "year" || c.billingInterval === "month" ? c.billingInterval : null,
    currentPeriodEnd: c.currentPeriodEnd, hasCustomer: Boolean(c.stripeCustomerId),
  };
}

export async function getBillingState(db: Db, companyId: number, now = new Date()): Promise<BillingState> {
  const [c] = await db.select().from(companies).where(eq(companies.id, companyId));
  return billingStateFor(c, now);
}

// The most lookups allowed this month: trial accounts get PLAN.trialLookups.
export function lookupLimitFor(state: BillingState, ownerLimit: number) {
  return state.enabled && !state.free && state.onTrial ? Math.min(ownerLimit, PLAN.trialLookups) : ownerLimit;
}

export async function userCount(db: Db, companyId: number) {
  const [r] = await db.select({ n: sql<number>`count(*)` }).from(memberships).where(eq(memberships.companyId, companyId));
  return Number(r?.n ?? 0);
}



// ---------- Subscribing and managing ----------

export async function startCheckout(db: Db, ctx: TenantContext, api: BillingApi, interval: BillingInterval, appUrl: string): Promise<string> {
  assertCan(ctx, "billing.manage");
  if (interval !== "month" && interval !== "year") throw new UserError("Pick monthly or yearly.");
  const [c] = await db.select().from(companies).where(eq(companies.id, ctx.companyId));
  const state = billingStateFor(c);
  if (state.subscribed) throw new UserError("You already have a subscription. Use Manage billing to change it.");
  let customerId = c.stripeCustomerId;
  if (!customerId) {
    const [me] = await db.select({ email: users.email }).from(users).where(eq(users.id, ctx.userId));
    customerId = await api.createCustomer({ companyId: c.id, name: c.name, email: me?.email ?? null });
    await db.update(companies).set({ stripeCustomerId: customerId }).where(eq(companies.id, c.id));
  }
  return api.createCheckout({
    customerId, companyId: c.id, interval, seats: seatCount(await userCount(db, c.id)),
    successUrl: `${appUrl}/app/billing?done=1`, cancelUrl: `${appUrl}/app/billing`,
  });
}

export async function openPortal(db: Db, ctx: TenantContext, api: BillingApi, appUrl: string): Promise<string> {
  assertCan(ctx, "billing.manage");
  const [c] = await db.select().from(companies).where(eq(companies.id, ctx.companyId));
  if (!c.stripeCustomerId) throw new UserError("There's no billing account yet. Subscribe first.");
  return api.createPortal({ customerId: c.stripeCustomerId, returnUrl: `${appUrl}/app/billing` });
}

// ---------- Keeping the company in step with Stripe ----------

// Reads a subscription from Stripe and saves its status on the company. Called from the webhook.
export async function syncSubscription(db: Db, api: BillingApi, subscriptionId: string, now = new Date()) {
  const sub = await api.getSubscription(subscriptionId);
  let [c] = sub.companyId ? await db.select().from(companies).where(eq(companies.id, sub.companyId)) : [];
  if (!c || (c.stripeCustomerId && c.stripeCustomerId !== sub.customerId)) {
    [c] = await db.select().from(companies).where(eq(companies.stripeCustomerId, sub.customerId));
  }
  if (!c) return null;
  // A company keeps one subscription: ignore events for an old one after a new one starts.
  if (c.stripeSubscriptionId && c.stripeSubscriptionId !== sub.id && sub.status !== "active" && sub.status !== "trialing") return c.id;
  const status = sub.status === "trialing" ? "active" : sub.status;
  await db
    .update(companies)
    .set({
      subscriptionStatus: status,
      stripeSubscriptionId: sub.id,
      stripeCustomerId: sub.customerId,
      billingInterval: sub.interval,
      currentPeriodEnd: sub.currentPeriodEnd,
      pastDueSince: status === "past_due" ? (c.pastDueSince ?? now) : null,
    })
    .where(eq(companies.id, c.id));
  if (status === "active" || status === "past_due") await syncSeats(db, api, c.id);
  return c.id;
}

// Makes the subscription's extra-user count match the team. Safe to call any time.
export async function syncSeats(db: Db, api: BillingApi, companyId: number) {
  const [c] = await db.select().from(companies).where(eq(companies.id, companyId));
  if (!c?.stripeSubscriptionId || !["active", "past_due"].includes(c.subscriptionStatus)) return;
  await api.setSeats(c.stripeSubscriptionId, seatCount(await userCount(db, companyId)));
}

// Minimal shape of the Stripe events we act on.
export type BillingEvent = { type: string; object: { id?: string; object?: string; subscription?: string | null; customer?: string | null } };

export async function handleBillingEvent(db: Db, api: BillingApi, event: BillingEvent) {
  const o = event.object;
  if (event.type === "checkout.session.completed" && o.subscription) return syncSubscription(db, api, o.subscription);
  if (event.type.startsWith("customer.subscription.") && o.id) return syncSubscription(db, api, o.id);
  if (event.type.startsWith("invoice.") && o.customer) {
    const [c] = await db.select().from(companies).where(eq(companies.stripeCustomerId, o.customer));
    if (c?.stripeSubscriptionId) return syncSubscription(db, api, c.stripeSubscriptionId);
  }
  return null;
}

// ---------- Lookup charges ----------

function monthKey(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

// Bills last month's lookups over the included amount, once per company and month.
// Monthly plans: the charge is added to the next monthly invoice. Yearly plans: billed right away.
export async function billLastMonthsLookups(db: Db, api: BillingApi, now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const month = monthKey(start);
  const free = freeCompanyIds();
  const subs = await db
    .select()
    .from(companies)
    .where(and(isNotNull(companies.stripeCustomerId), isNotNull(companies.stripeSubscriptionId), inArray(companies.subscriptionStatus, ["active", "past_due", "canceled", "unpaid"])));
  const done: { companyId: number; lookups: number; cents: number }[] = [];
  for (const c of subs) {
    if (free.has(c.id)) continue;
    const [already] = await db.select({ id: billingOverages.id }).from(billingOverages).where(and(eq(billingOverages.companyId, c.id), eq(billingOverages.month, month)));
    if (already) continue;
    const [r] = await db
      .select({ n: sql<number>`count(*)` })
      .from(lookups)
      .where(and(eq(lookups.companyId, c.id), eq(lookups.status, "ok"), gte(lookups.createdAt, start), lt(lookups.createdAt, end)));
    const n = Number(r?.n ?? 0);
    const cents = overageCents(n);
    // Claim the month first, so two cron runs can't both bill it.
    try {
      await db.insert(billingOverages).values({ companyId: c.id, month, lookups: n, amountCents: cents });
    } catch {
      continue;
    }
    if (cents > 0) {
      try {
        const ref = await api.addCharge({
          customerId: c.stripeCustomerId!, cents, standalone: c.billingInterval === "year",
          description: `Price lookups for ${month}: ${n - PLAN.includedLookups} over the ${PLAN.includedLookups} included, at ${PLAN.lookupCents}¢ each`,
        });
        await db.update(billingOverages).set({ stripeRef: ref }).where(and(eq(billingOverages.companyId, c.id), eq(billingOverages.month, month)));
      } catch (err) {
        // Release the claim so the next run tries again.
        await db.delete(billingOverages).where(and(eq(billingOverages.companyId, c.id), eq(billingOverages.month, month)));
        console.error(`Lookup charge for company ${c.id} (${month}) failed:`, err);
        continue;
      }
    }
    done.push({ companyId: c.id, lookups: n, cents });
  }
  return done;
}
