import { connection } from "next/server";
import { getDb } from "@/db";
import { apifyConfigured, realApify } from "@/server/apify";
import { collectStaleRuns } from "@/server/refresh";
import { secretMatches } from "@/server/secrets";
import { billingEnabled, billLastMonthsLookups } from "@/server/billing";
import { realBilling, stripeConfigured } from "@/server/stripe";

// Called every few minutes by an hPanel cron job as a safety net, in case an
// Apify webhook never arrived: GET /api/cron/refresh?key=CRON_SECRET
export async function GET(request: Request) {
  await connection();
  if (!secretMatches(new URL(request.url).searchParams.get("key"))) return new Response("forbidden", { status: 403 });
  const db = await getDb();
  // Bill last month's extra lookups (each company and month only once).
  let billed: unknown = null;
  if (billingEnabled() && stripeConfigured()) {
    try {
      billed = await billLastMonthsLookups(db, realBilling());
    } catch (err) {
      console.error("Lookup billing failed", err);
      billed = "error";
    }
  }
  if (!apifyConfigured()) return Response.json({ skipped: "APIFY_TOKEN not set", billed });
  const results = await collectStaleRuns(db, realApify(), 60_000);
  return Response.json({ ok: true, results, billed });
}
