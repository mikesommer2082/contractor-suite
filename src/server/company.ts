import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { companies } from "@/db/schema";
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
