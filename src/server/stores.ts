import { DEFAULT_MONTHLY_LOOKUP_LIMIT } from "@/lib/plans";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { companySettings, companyStores, RETAILERS, type Retailer } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { UserError } from "./errors";

// Which stores a company prices from, plus its lookup settings.

export type StoreChoice = { retailer: Retailer; storeNumber: string | null; storeName: string | null; enabled: boolean };

export async function getStoreSettings(db: Db, ctx: TenantContext) {
  assertCan(ctx, "data.view");
  const rows = await db.select().from(companyStores).where(eq(companyStores.companyId, ctx.companyId));
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.companyId, ctx.companyId));
  const stores: StoreChoice[] = RETAILERS.map((retailer) => {
    const r = rows.find((x) => x.retailer === retailer);
    return { retailer, storeNumber: r?.storeNumber ?? null, storeName: r?.storeName ?? null, enabled: r?.enabled ?? false };
  });
  return { stores, zip: settings?.zip ?? null, monthlyLookupLimit: settings?.monthlyLookupLimit ?? DEFAULT_MONTHLY_LOOKUP_LIMIT };
}

export async function saveStoreSettings(
  db: Db,
  ctx: TenantContext,
  input: { zip: string; stores: { retailer: Retailer; storeNumber: string; storeName: string; enabled: boolean }[] },
) {
  assertCan(ctx, "company.edit");
  const zip = input.zip.trim();
  if (zip && !/^\d{5}$/.test(zip)) throw new UserError("Enter a 5-digit ZIP code.");
  for (const s of input.stores) {
    const num = s.storeNumber.trim();
    if (num && !/^\d{1,6}$/.test(num)) throw new UserError(`Store numbers are digits only (check ${s.retailer}).`);
    if (s.enabled && !num && !zip) throw new UserError("Enter a store number for each store you turn on, or a ZIP code to use the nearest store.");
  }
  await db.transaction(async (tx) => {
    await tx.insert(companySettings).values({ companyId: ctx.companyId, zip: zip || null }).onDuplicateKeyUpdate({ set: { zip: zip || null } });
    for (const s of input.stores) {
      const values = { storeNumber: s.storeNumber.trim() || null, storeName: s.storeName.trim().slice(0, 200) || null, enabled: s.enabled };
      await tx.insert(companyStores).values({ companyId: ctx.companyId, retailer: s.retailer, ...values }).onDuplicateKeyUpdate({ set: values });
    }
  });
}

export async function setMonthlyLookupLimit(db: Db, ctx: TenantContext, limit: number) {
  assertCan(ctx, "billing.manage");
  if (!Number.isInteger(limit) || limit < 0 || limit > 1_000_000) throw new UserError("Enter a whole number of lookups.");
  await db.insert(companySettings).values({ companyId: ctx.companyId, monthlyLookupLimit: limit }).onDuplicateKeyUpdate({ set: { monthlyLookupLimit: limit } });
}

export async function enabledStores(db: Db, ctx: TenantContext) {
  const { stores, zip } = await getStoreSettings(db, ctx);
  return { stores: stores.filter((s) => s.enabled && (s.storeNumber || zip)), zip };
}

export async function storeFor(db: Db, ctx: TenantContext, retailer: Retailer) {
  const [row] = await db.select().from(companyStores).where(and(eq(companyStores.companyId, ctx.companyId), eq(companyStores.retailer, retailer)));
  return row ?? null;
}

// The stores to show on screen: the ones turned on, or all of them when none are.
export async function shownRetailers(db: Db, ctx: TenantContext): Promise<Retailer[]> {
  const { stores } = await getStoreSettings(db, ctx);
  const on = stores.filter((s) => s.enabled).map((s) => s.retailer);
  return on.length ? on : [...RETAILERS];
}
