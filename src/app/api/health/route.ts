import { connection } from "next/server";
import { pool } from "@/db";

// GET /api/health — confirms the app is running and can reach MySQL.
export async function GET() {
  await connection();
  const started = Date.now();
  if (!process.env.DATABASE_URL) {
    return Response.json({ app: "ok", database: "not configured" }, { status: 503 });
  }
  try {
    await pool.query("SELECT 1");
    return Response.json({ app: "ok", database: "ok", ms: Date.now() - started });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    return Response.json({ app: "ok", database: "error", message }, { status: 503 });
  }
}
