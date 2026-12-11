import { getDb } from "@/db";
import { realApify } from "@/server/apify";
import { collectByApifyRunId } from "@/server/refresh";
import { secretMatches } from "@/server/secrets";

// Apify calls this when a price-reading run finishes. We only use the run id
// from the message and then ask Apify directly for the run's real status.
export async function POST(request: Request) {
  const key = new URL(request.url).searchParams.get("key");
  if (!secretMatches(key)) return new Response("forbidden", { status: 403 });
  let runId: string | undefined;
  try {
    const body = await request.json();
    runId = body?.eventData?.actorRunId ?? body?.resource?.id;
  } catch {
    return new Response("bad request", { status: 400 });
  }
  if (!runId || !/^[A-Za-z0-9]{5,40}$/.test(runId)) return new Response("bad request", { status: 400 });
  try {
    const result = await collectByApifyRunId(await getDb(), realApify(), runId);
    return Response.json({ result });
  } catch (err) {
    console.error("[webhook] collect failed", err);
    return new Response("retry later", { status: 500 });
  }
}
