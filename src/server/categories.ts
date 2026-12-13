import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { categories, items } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { NotFoundError, UserError } from "./errors";

// Pricing categories and sub-categories (one level deep). Every read and write is
// filtered by the caller's company, so an id from another company behaves exactly
// like an id that doesn't exist.

export type CategoryInput = { name: string; markupBp: number | null; parentId?: number | null; position?: number };

export type CategoryView = {
  id: number;
  companyId: number;
  name: string;
  parentId: number | null;
  // "Lumber › Studs" for a sub-category, the name for a top-level one.
  label: string;
  depth: 0 | 1;
  // The markup items in this category get.
  markupBp: number;
  ownMarkupBp: number;
  inheritMarkup: boolean;
  position: number;
};

const byOrder = (a: { position: number; name: string }, b: { position: number; name: string }) => a.position - b.position || a.name.localeCompare(b.name);

// Categories in display order: each top-level category followed by its sub-categories.
export async function listCategories(db: Db, ctx: TenantContext): Promise<CategoryView[]> {
  assertCan(ctx.role, "data.view");
  const rows = await db.select().from(categories).where(eq(categories.companyId, ctx.companyId)).orderBy(asc(categories.name));
  const top = rows.filter((r) => r.parentId === null || !rows.some((p) => p.id === r.parentId)).sort(byOrder);
  const out: CategoryView[] = [];
  for (const p of top) {
    out.push({ id: p.id, companyId: p.companyId, name: p.name, parentId: null, label: p.name, depth: 0, markupBp: p.markupBp, ownMarkupBp: p.markupBp, inheritMarkup: false, position: p.position });
    for (const c of rows.filter((r) => r.parentId === p.id).sort(byOrder)) {
      out.push({
        id: c.id, companyId: c.companyId, name: c.name, parentId: p.id, label: `${p.name} › ${c.name}`, depth: 1,
        markupBp: c.inheritMarkup ? p.markupBp : c.markupBp, ownMarkupBp: c.markupBp, inheritMarkup: c.inheritMarkup, position: c.position,
      });
    }
  }
  return out;
}

export async function getCategory(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.view");
  const [row] = await db.select().from(categories).where(and(eq(categories.id, id), eq(categories.companyId, ctx.companyId)));
  if (!row) throw new NotFoundError("Category not found.");
  return row;
}

async function cleanInput(db: Db, ctx: TenantContext, input: CategoryInput, selfId: number | null) {
  const name = input.name.trim();
  if (!name) throw new UserError("Enter a category name.");
  if (input.markupBp !== null && (!Number.isInteger(input.markupBp) || input.markupBp < 0 || input.markupBp > 100000)) throw new UserError("Markup must be between 0% and 1000%.");
  const position = input.position ?? 0;
  if (!Number.isInteger(position) || Math.abs(position) > 100000) throw new UserError("Order must be a whole number.");
  const parentId = input.parentId ?? null;
  if (parentId !== null) {
    if (parentId === selfId) throw new UserError("A category can't be inside itself.");
    const [parent] = await db.select().from(categories).where(and(eq(categories.id, parentId), eq(categories.companyId, ctx.companyId)));
    if (!parent) throw new UserError("Pick a main category from the list.");
    if (parent.parentId !== null) throw new UserError("Sub-categories go one level deep. Pick a main category.");
    if (selfId !== null) {
      const [child] = await db.select({ id: categories.id }).from(categories).where(and(eq(categories.parentId, selfId), eq(categories.companyId, ctx.companyId))).limit(1);
      if (child) throw new UserError("This category has sub-categories, so it can't become a sub-category itself.");
    }
  }
  // MySQL's unique index ignores rows with no parent, so check top-level names here.
  const siblings = await db.select({ id: categories.id, name: categories.name, parentId: categories.parentId }).from(categories).where(eq(categories.companyId, ctx.companyId));
  if (siblings.some((s) => s.id !== selfId && s.parentId === parentId && s.name.toLowerCase() === name.toLowerCase())) {
    throw new UserError(parentId === null ? "You already have a category with that name." : "That category already has a sub-category with that name.");
  }
  // A sub-category with no markup typed uses its parent's.
  const inheritMarkup = parentId !== null && input.markupBp === null;
  return { name: name.slice(0, 120), markupBp: input.markupBp ?? 0, parentId, inheritMarkup, position };
}

export async function createCategory(db: Db, ctx: TenantContext, input: CategoryInput) {
  assertCan(ctx.role, "data.edit");
  const [r] = await db.insert(categories).values({ ...(await cleanInput(db, ctx, input, null)), companyId: ctx.companyId }).$returningId();
  return r.id;
}

export async function updateCategory(db: Db, ctx: TenantContext, id: number, input: CategoryInput) {
  assertCan(ctx.role, "data.edit");
  await getCategory(db, ctx, id);
  await db.update(categories).set(await cleanInput(db, ctx, input, id)).where(and(eq(categories.id, id), eq(categories.companyId, ctx.companyId)));
}

export async function deleteCategory(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.edit");
  const cat = await getCategory(db, ctx, id);
  await db.transaction(async (tx) => {
    // Items in a deleted sub-category move up to its main category; sub-categories of a
    // deleted main category become main categories.
    await tx.update(items).set({ categoryId: cat.parentId }).where(and(eq(items.categoryId, id), eq(items.companyId, ctx.companyId)));
    await tx.update(categories).set({ parentId: null, inheritMarkup: false }).where(and(eq(categories.parentId, id), eq(categories.companyId, ctx.companyId)));
    await tx.delete(categories).where(and(eq(categories.id, id), eq(categories.companyId, ctx.companyId)));
  });
}
