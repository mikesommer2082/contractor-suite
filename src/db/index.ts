import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema";
import { dbSettings } from "./config";

// One shared connection pool per server process, created on first use.
const globalForDb = globalThis as unknown as { pool?: mysql.Pool };

export function getPool(): mysql.Pool {
  if (!globalForDb.pool) {
    const settings = dbSettings();
    if (!settings) throw new Error("Database is not configured");
    globalForDb.pool = mysql.createPool({ ...settings, connectionLimit: 5, timezone: "Z" });
  }
  return globalForDb.pool;
}

export function getDb() {
  return drizzle(getPool(), { schema, mode: "default" });
}
