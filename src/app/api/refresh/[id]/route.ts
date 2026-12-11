import { getDb } from "@/db";
import { getCurrentUser } from "@/server/session";
import { apifyConfigured, realApify } from "@/server/apify";
import { getJob } from "@/server/refresh";
import { UserError } from "@/server/errors";

// Progress of one refresh, for the job page to poll.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("sign in", { status: 401 });
  const ctx = { userId: user.userId, companyId: user.companyId, role: user.role };
  try {
    const job = await getJob(await getDb(), ctx, Number((await params).id), apifyConfigured() ? realApify() : undefined);
    return Response.json(job);
  } catch (err) {
    if (err instanceof UserError) return new Response(err.message, { status: 404 });
    console.error(err);
    return new Response("error", { status: 500 });
  }
}
