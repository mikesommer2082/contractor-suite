// Runs once when the Next.js server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.SKIP_MIGRATIONS === "1") return;
  try {
    const { runMigrations } = await import("./server/migrate");
    await runMigrations();
    console.log("[startup] database migrations applied");
  } catch (err) {
    // Keep the site up so /api/health can report the problem.
    console.error("[startup] database migrations failed:", err);
  }
}
