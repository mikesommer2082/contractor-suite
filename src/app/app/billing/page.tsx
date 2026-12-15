import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { getBilling, requireContext } from "@/server/session";
import { can } from "@/server/permissions";
import { userCount } from "@/server/billing";
import { lookupsThisMonth } from "@/server/refresh";
import { stripeConfigured } from "@/server/stripe";
import { formatCents } from "@/lib/money";
import { overageCents, PLAN, planPriceCents, seatCount } from "@/lib/plans";
import { BRAND } from "@/lib/brand";
import { manageBillingAction, subscribeAction } from "../billing-actions";

// Whole dollars without cents ($69), otherwise with cents.
const money = (c: number) => (c % 100 === 0 ? `$${(c / 100).toLocaleString("en-US")}` : formatCents(c));
const day = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  const { ctx } = await requireContext();
  if (!can(ctx.role, "billing.manage")) redirect("/app");
  const { error, done } = await searchParams;
  const db = await getDb();
  const [b, users, used] = await Promise.all([getBilling(ctx.companyId), userCount(db, ctx.companyId), lookupsThisMonth(db, ctx.companyId)]);
  const extra = seatCount(users);
  const ready = stripeConfigured();

  return (
    <>
      <h1>Billing and subscription</h1>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {done && !b.subscribed ? <p className="ok" role="status">Thanks! Your payment is being confirmed. Refresh this page in a few seconds.</p> : null}

      <div className="card stack">
        <h2 style={{ margin: 0 }}>Your plan</h2>
        {!b.enabled || b.free ? (
          <p style={{ margin: 0 }}>Your company uses {BRAND.name} free of charge. Nothing to pay.</p>
        ) : b.subscribed ? (
          <>
            <p style={{ margin: 0 }}>
              <strong>{b.interval === "year" ? "Yearly" : "Monthly"} plan</strong> · {users} user{users === 1 ? "" : "s"} ·{" "}
              {money(planPriceCents(b.interval ?? "month", users))} per {b.interval ?? "month"}
              {b.currentPeriodEnd ? <> · renews {day(b.currentPeriodEnd)}</> : null}
            </p>
            {b.pastDue ? <p className="error" style={{ margin: 0 }}>Your last payment didn&apos;t go through. Update your card to keep editing{b.graceEndsAt ? ` after ${day(b.graceEndsAt)}` : ""}.</p> : null}
            <form action={manageBillingAction}><button className="btn" type="submit">Manage billing</button></form>
            <p className="note" style={{ margin: 0 }}>Update your card, see past invoices, switch between monthly and yearly, or cancel. This opens Stripe&apos;s secure page.</p>
          </>
        ) : (
          <>
            <p style={{ margin: 0 }}>
              {b.onTrial && !b.locked
                ? <>You&apos;re on the free trial: <strong>{b.trialDaysLeft} day{b.trialDaysLeft === 1 ? "" : "s"} left</strong> (ends {day(b.trialEndsAt)}). Subscribe any time; the trial includes {PLAN.trialLookups} price lookups.</>
                : <><strong>{b.lockReason ?? "No active subscription."}</strong> {BRAND.name} is read-only until you subscribe. Nothing has been deleted.</>}
            </p>
            {!ready ? <p className="note" style={{ margin: 0 }}>Payments aren&apos;t set up on the site yet.</p> : null}
            <div className="grid2">
              {(["month", "year"] as const).map((interval) => (
                <form key={interval} action={subscribeAction} className="card stack" style={{ margin: 0, background: "var(--soft)" }}>
                  <input type="hidden" name="interval" value={interval} />
                  <div><strong>{interval === "year" ? "Yearly" : "Monthly"}</strong></div>
                  <div style={{ fontSize: "1.6rem", fontWeight: 700 }}>
                    {money(planPriceCents(interval, users))}<span className="note" style={{ fontSize: "1rem", fontWeight: 400 }}> per {interval}</span>
                  </div>
                  <div className="note">
                    {money(interval === "year" ? PLAN.yearlyCents : PLAN.monthlyCents)} with {PLAN.includedUsers} user
                    {extra ? ` + ${extra} extra user${extra === 1 ? "" : "s"} at ${money(interval === "year" ? PLAN.extraUserYearlyCents : PLAN.extraUserMonthlyCents)} each` : ""}
                    {interval === "year" ? " · 2 months free" : ""}
                  </div>
                  <div><button className="btn" type="submit" disabled={!ready}>Subscribe {interval === "year" ? "yearly" : "monthly"}</button></div>
                </form>
              ))}
            </div>
            <p className="note" style={{ margin: 0 }}>You&apos;ll pay on Stripe&apos;s secure page; your card never touches this site. Have a promotion code? Enter it there.</p>
          </>
        )}
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0 }}>How billing works</h2>
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          <li>{money(PLAN.monthlyCents)} a month or {money(PLAN.yearlyCents)} a year, including {PLAN.includedUsers} user.</li>
          <li>Each extra user is {money(PLAN.extraUserMonthlyCents)} a month ({money(PLAN.extraUserYearlyCents)} a year). Adding or removing someone on the Team page adjusts the bill automatically, prorated.</li>
          <li>{PLAN.includedLookups} price lookups a month are included (one lookup = one item at one store). Extra lookups are {PLAN.lookupCents}¢ each, billed the next month. The monthly lookup limit on the Stores page caps that cost.</li>
          <li>If a payment fails, you have {PLAN.pastDueGraceDays} days to update the card before {BRAND.name} turns read-only. Nothing is ever deleted.</li>
        </ul>
        <p style={{ margin: 0 }}>
          This month: <strong>{used}</strong> lookup{used === 1 ? "" : "s"} used of {PLAN.includedLookups} included
          {used > PLAN.includedLookups && b.enabled && !b.free ? <> · {money(overageCents(used))} in extra lookups so far</> : null}.
        </p>
        <p className="note" style={{ margin: 0 }}>Company number: {ctx.companyId}</p>
      </div>
    </>
  );
}
