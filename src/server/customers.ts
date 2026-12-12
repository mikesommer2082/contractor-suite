import { and, asc, desc, eq, like, or } from "drizzle-orm";
import type { Db } from "@/db";
import { customers, estimates } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { NotFoundError, UserError } from "./errors";

// The company's customers. Every query is filtered by ctx.companyId.

export type CustomerInput = { name: string; phone: string; cellPhone: string; email: string; address: string; notes: string };

function clean(input: CustomerInput) {
  const name = input.name.trim();
  if (!name) throw new UserError("Enter the customer's name.");
  const email = input.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("That email address doesn't look right.");
  const opt = (v: string, n: number) => v.trim().slice(0, n) || null;
  return {
    name: name.slice(0, 200),
    phone: opt(input.phone, 40),
    cellPhone: opt(input.cellPhone, 40),
    email: opt(email, 254),
    address: opt(input.address, 300),
    notes: opt(input.notes, 1000),
  };
}

export async function createCustomer(db: Db, ctx: TenantContext, input: CustomerInput): Promise<number> {
  assertCan(ctx.role, "data.edit");
  const [r] = await db.insert(customers).values({ companyId: ctx.companyId, ...clean(input) }).$returningId();
  return r.id;
}

export async function updateCustomer(db: Db, ctx: TenantContext, id: number, input: CustomerInput) {
  assertCan(ctx.role, "data.edit");
  await getCustomer(db, ctx, id);
  await db.update(customers).set(clean(input)).where(and(eq(customers.id, id), eq(customers.companyId, ctx.companyId)));
}

export async function deleteCustomer(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.edit");
  await getCustomer(db, ctx, id);
  // Their estimates stay, without a customer attached.
  await db.delete(customers).where(and(eq(customers.id, id), eq(customers.companyId, ctx.companyId)));
}

export async function getCustomer(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.view");
  const [c] = await db.select().from(customers).where(and(eq(customers.id, id), eq(customers.companyId, ctx.companyId)));
  if (!c) throw new NotFoundError("Customer not found.");
  return c;
}

export async function listCustomers(db: Db, ctx: TenantContext, search = "") {
  assertCan(ctx.role, "data.view");
  const q = search.trim();
  const where = q
    ? and(eq(customers.companyId, ctx.companyId), or(like(customers.name, `%${q}%`), like(customers.phone, `%${q}%`), like(customers.cellPhone, `%${q}%`), like(customers.email, `%${q}%`), like(customers.address, `%${q}%`)))
    : eq(customers.companyId, ctx.companyId);
  return db.select().from(customers).where(where).orderBy(asc(customers.name)).limit(1000);
}

export async function customerEstimates(db: Db, ctx: TenantContext, customerId: number) {
  assertCan(ctx.role, "data.view");
  return db
    .select({ id: estimates.id, number: estimates.number, jobName: estimates.jobName, estimateDate: estimates.estimateDate, status: estimates.status })
    .from(estimates)
    .where(and(eq(estimates.companyId, ctx.companyId), eq(estimates.customerId, customerId)))
    .orderBy(desc(estimates.number));
}
