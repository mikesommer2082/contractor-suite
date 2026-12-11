import type { PoolOptions } from "mysql2/promise";

// Database settings come from either:
//  - DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME (preferred: no URL encoding needed), or
//  - DATABASE_URL = mysql://user:password@host:3306/database
export function dbSettings(): PoolOptions | null {
  const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, DATABASE_URL } = process.env;
  if (DB_HOST && DB_USER && DB_NAME) {
    return {
      host: DB_HOST.trim(),
      port: Number(DB_PORT || 3306),
      user: DB_USER.trim(),
      password: DB_PASSWORD ?? "",
      database: DB_NAME.trim(),
    };
  }
  if (DATABASE_URL) return { uri: DATABASE_URL.trim() };
  return null;
}

// Safe description of the settings for diagnostics (never includes the password).
export function dbSettingsSummary() {
  const s = dbSettings();
  if (!s) return null;
  if (s.uri) {
    try {
      const u = new URL(s.uri);
      return { source: "DATABASE_URL", host: u.hostname, user: decodeURIComponent(u.username), database: u.pathname.slice(1), passwordSet: u.password !== "" };
    } catch {
      return { source: "DATABASE_URL", error: "DATABASE_URL is not a valid mysql:// address" };
    }
  }
  return { source: "DB_* settings", host: s.host, user: s.user, database: s.database, passwordSet: Boolean(s.password) };
}
