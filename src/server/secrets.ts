import { timingSafeEqual } from "node:crypto";

// Shared secret for the cron job and Apify webhook URLs (CRON_SECRET).
export function secretMatches(given: string | null): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
