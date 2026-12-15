import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db, newCompany, newMember } from "./helpers";
import { billingOverages, companies, lookups, refreshJobs } from "@/db/schema";
import { billingStateFor, getBillingState, handleBillingEvent, lookupLimitFor, startCheckout, billLastMonthsLookups, type BillingApi, type SubscriptionInfo } from "@/server/billing";
import { assertCan, can, ReadOnlyError } from "@/server/permissions";
import { createItem } from "@/server/items";
import { planRefresh } from "@/server/refresh";
import { PLAN, planPriceCents, overageCents, DEFAULT_MONTHLY_LOOKUP_LIMIT } from "@/lib/plans";

const DAY = 86_400_000;

class FakeStripe implements BillingApi {
  customers: { companyId: number; name: string }[] = [];
  checkouts: { customerId: string; interval: string; seats: number }[] = [];
  subs = new Map<string, SubscriptionInfo>();
  seats = new Map<string, number>();
  charges: { customerId: string; cents: number; standalone: boolean; description: string }[] = [];
  async createCustomer(i: { companyId: number; name: string }) { this.customers.push(i); return `cus_${this.customers.length}`; }
  async createCheckout(i: { customerId: string; interval: string; seats: number }) { this.checkouts.push(i); return "https://checkout.example/session"; }
  async createPortal() { return "https://portal.example"; }
  async getSubscription(id: string) { return this.subs.get(id)!; }
  async setSeats(id: string, n: number) { this.seats.set(id, n); }
  async addCharge(i: { customerId: string; cents: number; description: string; standalone: boolean }) { this.charges.push(i); return `ii_${this.charges.length}`; }
}

describe("plan math", () => {
  it("prices plans, extra users and lookups", () => {
    expect(planPriceCents("month", 1)).toBe(6900);
    expect(planPriceCents("month", 3)).toBe(6900 + 2 * 1500);
    expect(planPriceCents("year", 2)).toBe(69000 + 15000);
    expect(overageCents(300)).toBe(0);
    expect(overageCents(350)).toBe(100);
    expect(DEFAULT_MONTHLY_LOOKUP_LIMIT).toBe(1300);
  });
});

describe("billing", () => {
  let stripe: FakeStripe;
  beforeEach(() => {
    process.env.BILLING_ENABLED = "1";
    delete process.env.BILLING_FREE_COMPANY_IDS;
    stripe = new FakeStripe();
  });
  afterEach(() => {
    delete process.env.BILLING_ENABLED;
    delete process.env.BILLING_FREE_COMPANY_IDS;
  });

  it("gives a 14-day trial, then goes read-only (unless billing is off or the company is free)", async () => {
    const d = await db();
    const owner = await newCompany("Trial Co");
    const [c] = await d.select().from(companies).where(eq(companies.id, owner.companyId));
    const now = new Date(c.createdAt.getTime() + 2 * DAY);
    const s = billingStateFor(c, now);
    expect(s).toMatchObject({ onTrial: true, locked: false, trialDaysLeft: 12 });
    expect(lookupLimitFor(s, 1300)).toBe(PLAN.trialLookups);

    const later = billingStateFor(c, new Date(c.createdAt.getTime() + 15 * DAY));
    expect(later).toMatchObject({ locked: true, lockReason: "Your free trial has ended." });
    const locked = { ...owner, locked: later.locked };
    expect(() => assertCan(locked, "data.edit")).toThrow(ReadOnlyError);
    expect(() => assertCan(locked, "company.edit")).toThrow(ReadOnlyError);
    expect(() => assertCan(locked, "data.view")).not.toThrow();
    expect(() => assertCan(locked, "team.manage")).not.toThrow();
    expect(() => assertCan(locked, "billing.manage")).not.toThrow();
    expect(can(locked, "data.edit")).toBe(false);
    // Locked actions really refuse.
    await expect(createItem(d, locked, { name: "X", unit: "ea", categoryId: null, markupBpOverride: null, laborCents: 0, costSource: "manual", manualCostCents: 100, notes: "", links: {} })).rejects.toThrow(/read-only/);

    process.env.BILLING_FREE_COMPANY_IDS = `999999, ${owner.companyId}`;
    expect(billingStateFor(c, new Date(c.createdAt.getTime() + 15 * DAY)).locked).toBe(false);
    delete process.env.BILLING_FREE_COMPANY_IDS;
    delete process.env.BILLING_ENABLED;
    expect(billingStateFor(c, new Date(c.createdAt.getTime() + 15 * DAY)).locked).toBe(false);
  });

  it("limits trial lookups when planning a refresh", async () => {
    const d = await db();
    const owner = await newCompany("Lookup Trial Co");
    expect((await planRefresh(d, owner, "all")).monthLimit).toBe(PLAN.trialLookups);
    delete process.env.BILLING_ENABLED;
    expect((await planRefresh(d, owner, "all")).monthLimit).toBe(DEFAULT_MONTHLY_LOOKUP_LIMIT);
  });

  it("subscribes through checkout and follows Stripe's subscription status", async () => {
    const d = await db();
    const owner = await newCompany("Sub Co");
    await newMember(owner, "estimator");
    await newMember(owner, "viewer");
    const est = await newMember(owner, "estimator");
    await expect(startCheckout(d, est, stripe, "month", "https://x")).rejects.toThrow(/permission/);

    expect(await startCheckout(d, owner, stripe, "year", "https://x")).toBe("https://checkout.example/session");
    expect(stripe.customers.length).toBe(1);
    expect(stripe.checkouts[0]).toMatchObject({ customerId: "cus_1", interval: "year", seats: 3 });
    await startCheckout(d, owner, stripe, "month", "https://x");
    expect(stripe.customers.length).toBe(1); // reuses the customer

    // Stripe reports the new subscription.
    const end = new Date(Date.now() + 365 * DAY);
    stripe.subs.set("sub_1", { id: "sub_1", status: "active", customerId: "cus_1", companyId: owner.companyId, interval: "year", currentPeriodEnd: end });
    await handleBillingEvent(d, stripe, { type: "checkout.session.completed", object: { subscription: "sub_1", customer: "cus_1" } });
    let s = await getBillingState(d, owner.companyId);
    expect(s).toMatchObject({ status: "active", subscribed: true, interval: "year", locked: false });
    expect(stripe.seats.get("sub_1")).toBe(3);
    await expect(startCheckout(d, owner, stripe, "month", "https://x")).rejects.toThrow(/already have/);

    // A failed payment: a grace period, then read-only.
    stripe.subs.set("sub_1", { ...stripe.subs.get("sub_1")!, status: "past_due" });
    await handleBillingEvent(d, stripe, { type: "invoice.payment_failed", object: { customer: "cus_1" } });
    s = await getBillingState(d, owner.companyId);
    expect(s).toMatchObject({ pastDue: true, locked: false });
    s = await getBillingState(d, owner.companyId, new Date(Date.now() + 8 * DAY));
    expect(s).toMatchObject({ locked: true, lockReason: "Your last payment didn't go through." });

    // Paid again.
    stripe.subs.set("sub_1", { ...stripe.subs.get("sub_1")!, status: "active" });
    await handleBillingEvent(d, stripe, { type: "customer.subscription.updated", object: { id: "sub_1" } });
    s = await getBillingState(d, owner.companyId, new Date(Date.now() + 8 * DAY));
    expect(s).toMatchObject({ locked: false, pastDue: false });

    // Canceled.
    stripe.subs.set("sub_1", { ...stripe.subs.get("sub_1")!, status: "canceled" });
    await handleBillingEvent(d, stripe, { type: "customer.subscription.deleted", object: { id: "sub_1" } });
    expect(await getBillingState(d, owner.companyId)).toMatchObject({ locked: true, subscribed: false });
  });

  it("bills last month's extra lookups once", async () => {
    const d = await db();
    const owner = await newCompany("Overage Co");
    const free = await newCompany("Free Co");
    for (const [ctx, cus] of [[owner, "cus_over"], [free, "cus_free"]] as const) {
      await d.update(companies).set({ subscriptionStatus: "active", stripeCustomerId: cus, stripeSubscriptionId: `sub_${cus}`, billingInterval: "month" }).where(eq(companies.id, ctx.companyId));
    }
    process.env.BILLING_FREE_COMPANY_IDS = String(free.companyId);
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10));
    for (const ctx of [owner, free]) {
      const [job] = await d.insert(refreshJobs).values({ companyId: ctx.companyId }).$returningId();
      const row = (status: "ok" | "failed") => ({ companyId: ctx.companyId, jobId: job.id, retailer: "lowes" as const, productId: "1", status, createdAt: lastMonth });
      await d.insert(lookups).values([...Array.from({ length: 350 }, () => row("ok")), ...Array.from({ length: 20 }, () => row("failed"))]);
      // This month's lookups don't count yet.
      await d.insert(lookups).values({ companyId: ctx.companyId, jobId: job.id, retailer: "lowes", productId: "1", status: "ok" });
    }
    const first = await billLastMonthsLookups(d, stripe, now);
    expect(first.find((r) => r.companyId === owner.companyId)).toMatchObject({ lookups: 350, cents: 100 });
    expect(first.find((r) => r.companyId === free.companyId)).toBeUndefined();
    const mine = stripe.charges.filter((c) => c.customerId === "cus_over");
    expect(mine).toEqual([expect.objectContaining({ cents: 100, standalone: false })]);
    await billLastMonthsLookups(d, stripe, now);
    expect(stripe.charges.filter((c) => c.customerId === "cus_over").length).toBe(1);
    const [row] = await d.select().from(billingOverages).where(eq(billingOverages.companyId, owner.companyId));
    expect(row).toMatchObject({ lookups: 350, amountCents: 100, stripeRef: expect.stringMatching(/^ii_/) });
  });
});
