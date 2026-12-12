import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { companies, companySettings } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { UserError } from "./errors";

export async function getCompany(db: Db, ctx: TenantContext) {
  assertCan(ctx.role, "data.view");
  const [c] = await db.select().from(companies).where(eq(companies.id, ctx.companyId));
  return c;
}

export async function renameCompany(db: Db, ctx: TenantContext, name: string) {
  assertCan(ctx.role, "company.edit");
  const clean = name.trim();
  if (!clean) throw new UserError("Enter a company name.");
  await db.update(companies).set({ name: clean.slice(0, 200) }).where(eq(companies.id, ctx.companyId));
}

export type CompanyProfile = {
  address: string | null;
  phone: string | null;
  email: string | null;
  defaultTaxBp: number;
  defaultLaborRateCents: number | null;
  estimateTerms: string | null;
};

// Company details printed on estimates, and the defaults new estimates start with.
export async function getCompanyProfile(db: Db, ctx: TenantContext): Promise<CompanyProfile> {
  assertCan(ctx.role, "data.view");
  const [s] = await db.select().from(companySettings).where(eq(companySettings.companyId, ctx.companyId));
  return {
    address: s?.address ?? null,
    phone: s?.phone ?? null,
    email: s?.email ?? null,
    defaultTaxBp: s?.defaultTaxBp ?? 0,
    defaultLaborRateCents: s?.defaultLaborRateCents ?? null,
    estimateTerms: s?.estimateTerms ?? null,
  };
}

export async function saveCompanyProfile(db: Db, ctx: TenantContext, p: CompanyProfile) {
  assertCan(ctx.role, "company.edit");
  if (p.defaultTaxBp < 0 || p.defaultTaxBp > 3000) throw new UserError("Sales tax must be between 0% and 30%.");
  if (p.defaultLaborRateCents !== null && (p.defaultLaborRateCents < 0 || p.defaultLaborRateCents > 100000)) throw new UserError("Labor rate must be between $0 and $1,000 an hour.");
  const values = {
    address: p.address?.trim().slice(0, 300) || null,
    phone: p.phone?.trim().slice(0, 40) || null,
    email: p.email?.trim().slice(0, 254) || null,
    defaultTaxBp: p.defaultTaxBp,
    defaultLaborRateCents: p.defaultLaborRateCents,
    estimateTerms: p.estimateTerms?.trim().slice(0, 2000) || null,
  };
  await db.insert(companySettings).values({ companyId: ctx.companyId, ...values }).onDuplicateKeyUpdate({ set: values });
}
