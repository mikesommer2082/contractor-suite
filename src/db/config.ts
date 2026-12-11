import type { PoolOptions } from "mysql2/promise";

// Database settings come from either:
//  - DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME (preferred: no URL encoding needed), or
//  - DATABASE_URL = mysql://user:password@host:3306/database
export function dbSettings(): PoolOptions | null {
  const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, DATABASE_URL } = process.env;
  if (DB_HOST && DB_USER && DB_NAME) {
    return {
      host: clean(DB_HOST),
      port: Number(DB_PORT || 3306),
      user: clean(DB_USER),
      password: clean(DB_PASSWORD),
      database: clean(DB_NAME),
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
      return { source: "DATABASE_URL", host: u.hostname, user: mask(decodeURIComponent(u.username)), database: mask(u.pathname.slice(1)), passwordSet: u.password !== "" };
    } catch {
      return { source: "DATABASE_URL", error: "DATABASE_URL is not a valid mysql:// address" };
    }
  }
  return { source: "DB_* settings", host: s.host, user: mask(s.user), database: mask(s.database), passwordSet: Boolean(s.password), passwordLength: (s.password ?? "").length };
}

// Show only the start of a value, so a mistyped secret is never displayed in full.
function mask(value?: string) {
  if (!value) return "(empty)";
  return value.length <= 4 ? "****" : `${value.slice(0, 4)}... (${value.length} characters)`;
}

// Remove stray whitespace and surrounding quotes that can sneak in when pasting.
function clean(value?: string) {
  let v = (value ?? "").trim();
  if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) v = v.slice(1, -1);
  return v;
}
