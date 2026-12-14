import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { companies, companySettings } from "@/db/schema";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { THEMES } from "@/lib/themes";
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
  // Invoice defaults. Left out when saving = keep what's stored.
  invoiceTerms?: string | null;
  invoiceDueDays?: number;
};

// Company details printed on estimates, and the defaults new estimates start with.
export async function getCompanyProfile(db: Db, ctx: TenantContext): Promise<CompanyProfile> {
  assertCan(ctx.role, "data.view");
  const [s] = await db
    .select({
      address: companySettings.address, phone: companySettings.phone, email: companySettings.email, defaultTaxBp: companySettings.defaultTaxBp,
      defaultLaborRateCents: companySettings.defaultLaborRateCents, estimateTerms: companySettings.estimateTerms,
      invoiceTerms: companySettings.invoiceTerms, invoiceDueDays: companySettings.invoiceDueDays,
    })
    .from(companySettings)
    .where(eq(companySettings.companyId, ctx.companyId));
  return {
    address: s?.address ?? null,
    phone: s?.phone ?? null,
    email: s?.email ?? null,
    defaultTaxBp: s?.defaultTaxBp ?? 0,
    defaultLaborRateCents: s?.defaultLaborRateCents ?? null,
    estimateTerms: s?.estimateTerms ?? null,
    invoiceTerms: s?.invoiceTerms ?? null,
    invoiceDueDays: s?.invoiceDueDays ?? 30,
  };
}

export async function saveCompanyProfile(db: Db, ctx: TenantContext, p: CompanyProfile) {
  assertCan(ctx.role, "company.edit");
  if (p.defaultTaxBp < 0 || p.defaultTaxBp > 3000) throw new UserError("Sales tax must be between 0% and 30%.");
  if (p.defaultLaborRateCents !== null && (p.defaultLaborRateCents < 0 || p.defaultLaborRateCents > 100000)) throw new UserError("Labor rate must be between $0 and $1,000 an hour.");
  if (p.invoiceDueDays !== undefined && (!Number.isInteger(p.invoiceDueDays) || p.invoiceDueDays < 0 || p.invoiceDueDays > 365)) {
    throw new UserError("Days until an invoice is due must be between 0 and 365.");
  }
  const values = {
    ...(p.invoiceTerms !== undefined ? { invoiceTerms: p.invoiceTerms?.trim().slice(0, 2000) || null } : {}),
    ...(p.invoiceDueDays !== undefined ? { invoiceDueDays: p.invoiceDueDays } : {}),
    address: p.address?.trim().slice(0, 300) || null,
    phone: p.phone?.trim().slice(0, 40) || null,
    email: p.email?.trim().slice(0, 254) || null,
    defaultTaxBp: p.defaultTaxBp,
    defaultLaborRateCents: p.defaultLaborRateCents,
    estimateTerms: p.estimateTerms?.trim().slice(0, 2000) || null,
  };
  await db.insert(companySettings).values({ companyId: ctx.companyId, ...values }).onDuplicateKeyUpdate({ set: values });
}

// ---------- Look and feel ----------

export type Branding = { theme: string | null; logoVersion: string | null; address: string | null; phone: string | null; email: string | null };

// What the page header needs. The logo itself is served by /api/logo; here we only
// get a short fingerprint of it so browsers can cache it until it changes.
export async function getBranding(db: Db, ctx: TenantContext): Promise<Branding> {
  const [s] = await db
    .select({
      theme: companySettings.theme, address: companySettings.address, phone: companySettings.phone, email: companySettings.email,
      logoHash: sql<string | null>`md5(${companySettings.logoDataUrl})`,
    })
    .from(companySettings)
    .where(eq(companySettings.companyId, ctx.companyId));
  return { theme: s?.theme ?? null, logoVersion: s?.logoHash ? s.logoHash.slice(0, 10) : null, address: s?.address ?? null, phone: s?.phone ?? null, email: s?.email ?? null };
}

export async function getLogo(db: Db, ctx: TenantContext): Promise<{ type: string; bytes: Buffer } | null> {
  const [s] = await db.select({ logo: companySettings.logoDataUrl }).from(companySettings).where(eq(companySettings.companyId, ctx.companyId));
  const m = s?.logo?.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  return m ? { type: m[1], bytes: Buffer.from(m[2], "base64") } : null;
}

export async function saveTheme(db: Db, ctx: TenantContext, theme: string) {
  assertCan(ctx.role, "company.edit");
  if (!THEMES.some((t) => t.id === theme)) throw new UserError("Pick one of the themes.");
  await db.insert(companySettings).values({ companyId: ctx.companyId, theme }).onDuplicateKeyUpdate({ set: { theme } });
}

const LOGO_TYPES: Record<string, (b: Buffer) => boolean> = {
  "image/png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8,
  "image/gif": (b) => b.subarray(0, 4).toString("ascii") === "GIF8",
  "image/webp": (b) => b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP",
};
export const MAX_LOGO_BYTES = 300_000;

// Logo images: PNG, JPEG, GIF or WebP only (no SVG, which can carry scripts), checked by content.
export async function saveLogo(db: Db, ctx: TenantContext, bytes: Buffer) {
  assertCan(ctx.role, "company.edit");
  if (bytes.length === 0) throw new UserError("Choose an image file.");
  if (bytes.length > MAX_LOGO_BYTES) throw new UserError("That image is too big. Use one under 300 KB.");
  const type = Object.keys(LOGO_TYPES).find((t) => LOGO_TYPES[t](bytes));
  if (!type) throw new UserError("Use a PNG, JPG, GIF or WebP image.");
  const logoDataUrl = `data:${type};base64,${bytes.toString("base64")}`;
  await db.insert(companySettings).values({ companyId: ctx.companyId, logoDataUrl }).onDuplicateKeyUpdate({ set: { logoDataUrl } });
  return createHash("md5").update(logoDataUrl).digest("hex").slice(0, 10);
}

export async function removeLogo(db: Db, ctx: TenantContext) {
  assertCan(ctx.role, "company.edit");
  await db.update(companySettings).set({ logoDataUrl: null }).where(eq(companySettings.companyId, ctx.companyId));
}
