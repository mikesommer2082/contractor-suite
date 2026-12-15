import { connection } from "next/server";
import { getDb } from "@/db";
import { handleBillingEvent } from "@/server/billing";
import { realBilling, stripeConfigured, verifyStripeEvent } from "@/server/stripe";

// Stripe calls this when a subscription starts, changes, renews or a payment fails.
// Set it up in Stripe: Developers > Webhooks > Add endpoint, https://<site>/api/stripe/webhook
export async function POST(request: Request) {
  await connection();
  if (!stripeConfigured()) return new Response("billing not configured", { status: 503 });
  const body = await request.text();
  let event;
  try {
    event = verifyStripeEvent(body, request.headers.get("stripe-signature"));
  } catch {
    return new Response("bad signature", { status: 400 });
  }
  try {
    await handleBillingEvent(await getDb(), realBilling(), event);
  } catch (err) {
    console.error("Stripe webhook failed", event.type, err);
    return new Response("error", { status: 500 }); // Stripe retries
  }
  return Response.json({ received: true });
}
