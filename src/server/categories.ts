import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { categories } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { NotFoundError, UserError } from "./errors";

// Pricing categories. Every read and write is filtered by the caller's company,
// so an id from another company behaves exactly like an id that doesn't exist.

export async function listCategories(db: Db, ctx: TenantContext) {
  assertCan(ctx.role, "data.view");
  return db.select().from(categories).where(eq(categories.companyId, ctx.companyId)).orderBy(asc(categories.name));
}

export async function getCategory(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.view");
  const [row] = await db.select().from(categories).where(and(eq(categories.id, id), eq(categories.companyId, ctx.companyId)));
  if (!row) throw new NotFoundError("Category not found.");
  return row;
}

function cleanInput(input: { name: string; markupBp: number }) {
  const name = input.name.trim();
  if (!name) throw new UserError("Enter a category name.");
  if (!Number.isInteger(input.markupBp) || input.markupBp < 0 || input.markupBp > 100000) throw new UserError("Markup must be between 0% and 1000%.");
  return { name: name.slice(0, 120), markupBp: input.markupBp };
}

export async function createCategory(db: Db, ctx: TenantContext, input: { name: string; markupBp: number }) {
  assertCan(ctx.role, "data.edit");
  const [r] = await db.insert(categories).values({ ...cleanInput(input), companyId: ctx.companyId }).$returningId();
  return r.id;
}

export async function updateCategory(db: Db, ctx: TenantContext, id: number, input: { name: string; markupBp: number }) {
  assertCan(ctx.role, "data.edit");
  const res = await db.update(categories).set(cleanInput(input)).where(and(eq(categories.id, id), eq(categories.companyId, ctx.companyId)));
  if (res[0].affectedRows === 0) throw new NotFoundError("Category not found.");
}

export async function deleteCategory(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.edit");
  const res = await db.delete(categories).where(and(eq(categories.id, id), eq(categories.companyId, ctx.companyId)));
  if (res[0].affectedRows === 0) throw new NotFoundError("Category not found.");
}
