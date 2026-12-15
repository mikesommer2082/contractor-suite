import Stripe from "stripe";
import { BRAND } from "@/lib/brand";
import { PLAN, type BillingInterval } from "@/lib/plans";
import type { BillingApi, BillingEvent, SubscriptionInfo } from "./billing";

// Stripe, set up with STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET (hPanel environment variables).
// Prices are found by lookup key and created from src/lib/plans.ts when missing or changed,
// so nothing needs to be set up by hand in the Stripe dashboard.

export function stripeConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

let client: Stripe | null = null;
function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY is not set");
  client ??= new Stripe(process.env.STRIPE_SECRET_KEY);
  return client;
}

type PriceKey = "base_month" | "base_year" | "seat_month" | "seat_year";
const PRICES: Record<PriceKey, { lookupKey: string; product: "base" | "seat"; cents: number; interval: BillingInterval }> = {
  base_month: { lookupKey: "costwell_base_month", product: "base", cents: PLAN.monthlyCents, interval: "month" },
  base_year: { lookupKey: "costwell_base_year", product: "base", cents: PLAN.yearlyCents, interval: "year" },
  seat_month: { lookupKey: "costwell_seat_month", product: "seat", cents: PLAN.extraUserMonthlyCents, interval: "month" },
  seat_year: { lookupKey: "costwell_seat_year", product: "seat", cents: PLAN.extraUserYearlyCents, interval: "year" },
};
const PRODUCT_NAME = { base: `${BRAND.name} subscription (includes ${PLAN.includedUsers} user)`, seat: `${BRAND.name} extra user` };
const isSeatKey = (k: string | null | undefined) => Boolean(k?.startsWith("costwell_seat_"));

let priceCache: { at: number; ids: Record<PriceKey, string> } | null = null;

// Price ids for each plan price, creating or replacing Stripe prices to match PLAN.
async function ensurePrices(): Promise<Record<PriceKey, string>> {
  if (priceCache && Date.now() - priceCache.at < 10 * 60_000) return priceCache.ids;
  const s = stripe();
  const keys = Object.keys(PRICES) as PriceKey[];
  const found = await s.prices.list({ lookup_keys: keys.map((k) => PRICES[k].lookupKey), active: true, limit: 10 });
  const ids = {} as Record<PriceKey, string>;
  const productIds: Partial<Record<"base" | "seat", string>> = {};
  for (const p of found.data) {
    const k = keys.find((x) => PRICES[x].lookupKey === p.lookup_key);
    if (k) productIds[PRICES[k].product] ??= typeof p.product === "string" ? p.product : p.product.id;
  }
  for (const k of keys) {
    const want = PRICES[k];
    const have = found.data.find((p) => p.lookup_key === want.lookupKey);
    if (have && have.unit_amount === want.cents && have.recurring?.interval === want.interval && have.currency === "usd") {
      ids[k] = have.id;
      continue;
    }
    if (!productIds[want.product]) productIds[want.product] = (await s.products.create({ name: PRODUCT_NAME[want.product] })).id;
    const created = await s.prices.create({
      product: productIds[want.product]!, currency: "usd", unit_amount: want.cents, recurring: { interval: want.interval },
      lookup_key: want.lookupKey, transfer_lookup_key: true,
    });
    if (have) await s.prices.update(have.id, { active: false });
    ids[k] = created.id;
  }
  priceCache = { at: Date.now(), ids };
  return ids;
}

function toInfo(sub: Stripe.Subscription): SubscriptionInfo {
  const items = sub.items.data;
  const base = items.find((i) => !isSeatKey(i.price.lookup_key)) ?? items[0];
  const ends = items.map((i) => i.current_period_end).filter((n): n is number => typeof n === "number");
  return {
    id: sub.id,
    status: sub.status,
    customerId: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
    companyId: Number(sub.metadata?.companyId) || null,
    interval: base?.price.recurring?.interval === "year" ? "year" : "month",
    currentPeriodEnd: ends.length ? new Date(Math.max(...ends) * 1000) : null,
  };
}

export function realBilling(): BillingApi {
  return {
    async createCustomer({ companyId, name, email }) {
      const c = await stripe().customers.create({ name, ...(email ? { email } : {}), metadata: { companyId: String(companyId) } });
      return c.id;
    },
    async createCheckout({ customerId, companyId, interval, seats, successUrl, cancelUrl }) {
      const ids = await ensurePrices();
      const session = await stripe().checkout.sessions.create({
        mode: "subscription",
        customer: customerId,
        client_reference_id: String(companyId),
        line_items: [
          { price: interval === "year" ? ids.base_year : ids.base_month, quantity: 1 },
          ...(seats > 0 ? [{ price: interval === "year" ? ids.seat_year : ids.seat_month, quantity: seats }] : []),
        ],
        allow_promotion_codes: true,
        subscription_data: { metadata: { companyId: String(companyId) } },
        metadata: { companyId: String(companyId) },
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      if (!session.url) throw new Error("Stripe did not return a checkout link");
      return session.url;
    },
    async createPortal({ customerId, returnUrl }) {
      const p = await stripe().billingPortal.sessions.create({ customer: customerId, return_url: returnUrl });
      return p.url;
    },
    async getSubscription(id) {
      return toInfo(await stripe().subscriptions.retrieve(id));
    },
    async setSeats(subscriptionId, seats) {
      const s = stripe();
      const sub = await s.subscriptions.retrieve(subscriptionId);
      const info = toInfo(sub);
      const seatItem = sub.items.data.find((i) => isSeatKey(i.price.lookup_key));
      if (seats <= 0) {
        if (seatItem) await s.subscriptionItems.del(seatItem.id, { proration_behavior: "create_prorations" });
        return;
      }
      if (!seatItem) {
        const ids = await ensurePrices();
        await s.subscriptionItems.create({ subscription: subscriptionId, price: info.interval === "year" ? ids.seat_year : ids.seat_month, quantity: seats, proration_behavior: "create_prorations" });
      } else if (seatItem.quantity !== seats) {
        await s.subscriptionItems.update(seatItem.id, { quantity: seats, proration_behavior: "create_prorations" });
      }
    },
    async addCharge({ customerId, cents, description, standalone }) {
      const s = stripe();
      if (!standalone) {
        const item = await s.invoiceItems.create({ customer: customerId, amount: cents, currency: "usd", description });
        return item.id;
      }
      const inv = await s.invoices.create({ customer: customerId, collection_method: "charge_automatically", auto_advance: true, pending_invoice_items_behavior: "exclude" });
      await s.invoiceItems.create({ customer: customerId, amount: cents, currency: "usd", description, invoice: inv.id });
      await s.invoices.finalizeInvoice(inv.id!);
      return inv.id!;
    },
  };
}

// Checks the Stripe-Signature header and returns the event, or throws.
export function verifyStripeEvent(body: string, signature: string | null): BillingEvent {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !signature) throw new Error("missing webhook secret or signature");
  const e = stripe().webhooks.constructEvent(body, signature, secret);
  const o = e.data.object as unknown as Record<string, unknown>;
  const ref = (v: unknown) => (typeof v === "string" ? v : v && typeof v === "object" && "id" in v ? String((v as { id: unknown }).id) : null);
  return { type: e.type, object: { id: ref(o.id) ?? undefined, object: String(o.object ?? ""), subscription: ref(o.subscription), customer: ref(o.customer) } };
}
