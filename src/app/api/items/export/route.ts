import { getDb } from "@/db";
import { getCurrentUser } from "@/server/session";
import { exportCsv } from "@/server/import-export";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("Please sign in", { status: 401 });
  const csv = await exportCsv(await getDb(), { userId: user.userId, companyId: user.companyId, role: user.role });
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="pricing-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
