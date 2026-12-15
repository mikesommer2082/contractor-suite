"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { field } from "@/server/form";
import { openPortal, startCheckout } from "@/server/billing";
import { realBilling, stripeConfigured } from "@/server/stripe";
import { UserError } from "@/server/errors";
import { appUrl } from "@/server/mail";

function fail(err: unknown): never {
  const msg = err instanceof UserError ? err.message : "Couldn't reach the payment service. Try again in a minute.";
  if (!(err instanceof UserError)) console.error("Billing action failed", err);
  redirect(`/app/billing?error=${encodeURIComponent(msg)}`);
}

// Sends the owner to Stripe's secure checkout page.
export async function subscribeAction(form: FormData) {
  const { ctx } = await requireContext();
  if (!stripeConfigured()) redirect(`/app/billing?error=${encodeURIComponent("Payments aren't set up on the site yet.")}`);
  let url: string;
  try {
    url = await startCheckout(await getDb(), ctx, realBilling(), field(form, "interval") === "year" ? "year" : "month", appUrl(""));
  } catch (err) {
    fail(err);
  }
  redirect(url);
}

// Sends the owner to Stripe's billing portal: card, invoices, plan, cancel.
export async function manageBillingAction() {
  const { ctx } = await requireContext();
  if (!stripeConfigured()) redirect(`/app/billing?error=${encodeURIComponent("Payments aren't set up on the site yet.")}`);
  let url: string;
  try {
    url = await openPortal(await getDb(), ctx, realBilling(), appUrl(""));
  } catch (err) {
    fail(err);
  }
  redirect(url);
}
