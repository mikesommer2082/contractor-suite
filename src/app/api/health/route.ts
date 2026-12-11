import { connection } from "next/server";
import { getPool } from "@/db";
import { dbSettingsSummary } from "@/db/config";

// GET /api/health — confirms the app is running and can reach MySQL.
// Shows which host/user/database it tried (never the password) to help setup.
export async function GET() {
  await connection();
  const settings = dbSettingsSummary();
  if (!settings) {
    return Response.json({ app: "ok", database: "not configured" }, { status: 503 });
  }
  const started = Date.now();
  try {
    await getPool().query("SELECT 1");
    return Response.json({ app: "ok", database: "ok", ms: Date.now() - started });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    return Response.json({ app: "ok", database: "error", message, settings }, { status: 503 });
  }
}
