import path from "node:path";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { getDb } from "@/db";

// Applies any new files in /drizzle to the database. Runs once when the server
// starts (see src/instrumentation.ts), so each deploy updates the tables itself.
export async function runMigrations() {
  const db = await getDb();
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
}
