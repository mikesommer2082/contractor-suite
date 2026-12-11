import { connection } from "next/server";
import { getDb } from "@/db";
import { apifyConfigured, realApify } from "@/server/apify";
import { collectStaleRuns } from "@/server/refresh";
import { secretMatches } from "@/server/secrets";

// Called every few minutes by an hPanel cron job as a safety net, in case an
// Apify webhook never arrived: GET /api/cron/refresh?key=CRON_SECRET
export async function GET(request: Request) {
  await connection();
  if (!secretMatches(new URL(request.url).searchParams.get("key"))) return new Response("forbidden", { status: 403 });
  if (!apifyConfigured()) return Response.json({ skipped: "APIFY_TOKEN not set" });
  const results = await collectStaleRuns(await getDb(), realApify(), 60_000);
  return Response.json({ ok: true, results });
}
