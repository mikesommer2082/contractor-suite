// Money is stored as whole cents; markups as basis points (2500 = 25%).

export function formatCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "—";
  const sign = cents < 0 ? "-" : "";
  const dollars = (Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sign}$${dollars}`;
}

// "$1,234.5" / "12" / "" -> cents, or null when blank. Throws on nonsense.
export function parseDollars(input: string): number | null {
  const s = input.replace(/[$,\s]/g, "");
  if (s === "") return null;
  if (!/^-?\d*(\.\d{0,4})?$/.test(s) || s === "." || s === "-") throw new Error(`"${input}" is not a dollar amount.`);
  return Math.round(Number(s) * 100);
}

// Hours are stored in hundredths: 25 = 0.25 hr.
export function formatHours(x100: number | null | undefined): string {
  if (x100 === null || x100 === undefined) return "";
  return `${Number((x100 / 100).toFixed(2))} hr`;
}

// "0.25" / "1.5 hr" / "" -> hundredths of an hour, or null when blank. Throws on nonsense.
export function parseHours(input: string): number | null {
  const s = input.replace(/\s|hours?|hrs?/gi, "");
  if (s === "") return null;
  if (!/^\d*(\.\d{0,2})?$/.test(s) || s === ".") throw new Error(`"${input}" is not a number of hours.`);
  return Math.round(Number(s) * 100);
}

// Units per package are stored in thousandths: 100000 = 100.
export function formatQty(x1000: number | null | undefined): string {
  if (x1000 === null || x1000 === undefined) return "";
  return String(Number((x1000 / 1000).toFixed(3)));
}

// "100" / "12.5" / "" -> thousandths, or null when blank. Throws on nonsense or zero.
export function parsePackQty(input: string): number | null {
  const s = input.replace(/[,\s]/g, "");
  if (s === "") return null;
  if (!/^\d*(\.\d{0,3})?$/.test(s) || s === ".") throw new Error(`"${input}" is not a number of units.`);
  const v = Math.round(Number(s) * 1000);
  if (v <= 0) throw new Error("Units per package must be more than 0.");
  if (v > 1_000_000_000) throw new Error("Units per package must be 1,000,000 or less.");
  return v;
}

// Store price for a package -> cost per unit, in cents (rounded to the nearest cent).
export function perUnitCents(packageCents: number | null, packQtyX1000: number | null | undefined): number | null {
  if (packageCents === null) return null;
  if (!packQtyX1000 || packQtyX1000 === 1000) return packageCents;
  return Math.round((packageCents * 1000) / packQtyX1000);
}

export function formatPercentBp(bp: number | null | undefined): string {
  if (bp === null || bp === undefined) return "";
  return `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 2)}%`;
}

// "25" / "25%" / "12.5" -> basis points, or null when blank.
export function parsePercent(input: string): number | null {
  const s = input.replace(/[%\s]/g, "");
  if (s === "") return null;
  if (!/^\d*(\.\d{0,2})?$/.test(s) || s === ".") throw new Error(`"${input}" is not a percentage.`);
  return Math.round(Number(s) * 100);
}
