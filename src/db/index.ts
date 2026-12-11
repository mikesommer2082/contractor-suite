import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import fs from "node:fs";
import * as schema from "./schema";
import { dbSettings } from "./config";

// One shared connection pool per server process, created on first use.
// On Hostinger the app may run on the same machine as MySQL, where the user is
// only allowed from "localhost" (Unix socket). So we try the configured host
// first, then the local socket and loopback addresses, and keep the first that works.
const g = globalThis as unknown as { pool?: mysql.Pool; route?: string; attempts?: Attempt[] };

export type Attempt = { route: string; ok: boolean; error?: string };

const SOCKETS = ["/var/lib/mysql/mysql.sock", "/run/mysqld/mysqld.sock", "/var/run/mysqld/mysqld.sock", "/tmp/mysql.sock"];

function candidates(): { route: string; opts: mysql.PoolOptions }[] {
  const base = dbSettings();
  if (!base) return [];
  if (base.uri) return [{ route: "DATABASE_URL", opts: { uri: base.uri } }];
  const { host, ...rest } = base;
  const list: { route: string; opts: mysql.PoolOptions }[] = [];
  if (process.env.DB_SOCKET) list.push({ route: `socket ${process.env.DB_SOCKET}`, opts: { ...rest, socketPath: process.env.DB_SOCKET } });
  list.push({ route: `host ${host}`, opts: { ...rest, host } });
  for (const s of SOCKETS) if (fs.existsSync(s)) list.push({ route: `socket ${s}`, opts: { ...rest, socketPath: s } });
  for (const h of ["127.0.0.1", "localhost"]) if (h !== host) list.push({ route: `host ${h}`, opts: { ...rest, host: h } });
  // Some panels show names with capitals but MySQL stores them in lowercase.
  if (rest.user && rest.user !== rest.user.toLowerCase()) {
    const lower = { ...rest, user: rest.user.toLowerCase(), database: rest.database?.toLowerCase() };
    list.push({ route: `host ${host} (lowercase names)`, opts: { ...lower, host } });
    const sock = SOCKETS.find((s) => fs.existsSync(s));
    if (sock) list.push({ route: `socket ${sock} (lowercase names)`, opts: { ...lower, socketPath: sock } });
  }
  return list;
}

export async function getPool(): Promise<mysql.Pool> {
  if (g.pool) return g.pool;
  const list = candidates();
  if (list.length === 0) throw new Error("Database is not configured");
  const attempts: Attempt[] = [];
  for (const c of list) {
    const pool = mysql.createPool({ ...c.opts, connectionLimit: 5, timezone: "Z", connectTimeout: 5000 });
    try {
      await pool.query("SELECT 1");
      g.pool = pool;
      g.route = c.route;
      g.attempts = [...attempts, { route: c.route, ok: true }];
      return pool;
    } catch (err) {
      attempts.push({ route: c.route, ok: false, error: err instanceof Error ? err.message : String(err) });
      await pool.end().catch(() => {});
    }
  }
  g.attempts = attempts;
  const e = new Error(attempts.map((a) => `${a.route}: ${a.error}`).join(" | "));
  (e as Error & { attempts?: Attempt[] }).attempts = attempts;
  throw e;
}

export function connectionRoute() {
  return g.route;
}

export async function getDb() {
  return drizzle(await getPool(), { schema, mode: "default" });
}

export type Db = Awaited<ReturnType<typeof getDb>>;
