import { connection } from "next/server";
import { getPool, connectionRoute, type Attempt } from "@/db";
import { dbSettingsSummary } from "@/db/config";

// GET /api/health — confirms the app is running and can reach MySQL.
// On failure it lists each connection route tried (never the password).
export async function GET() {
  await connection();
  const settings = dbSettingsSummary();
  if (!settings) {
    return Response.json({ app: "ok", database: "not configured" }, { status: 503 });
  }
  const started = Date.now();
  try {
    const pool = await getPool();
    await pool.query("SELECT 1");
    return Response.json({ app: "ok", database: "ok", via: connectionRoute(), ms: Date.now() - started });
  } catch (err) {
    const attempts = (err as { attempts?: Attempt[] }).attempts;
    const message = err instanceof Error ? err.message : "unknown error";
    return Response.json({ app: "ok", database: "error", attempts: attempts ?? message, settings }, { status: 503 });
  }
}
