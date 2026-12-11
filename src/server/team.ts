import { and, asc, eq, ne } from "drizzle-orm";
import type { Db } from "@/db";
import { companies, memberships, users, ROLES, type Role } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { ForbiddenError, NotFoundError, UserError } from "./errors";
import { normalizeEmail, sendInvite, deleteAllSessions } from "./accounts";

// Team members of the signed-in user's company. Every query is filtered by ctx.companyId.

export type Member = { userId: number; name: string; email: string; role: Role; pending: boolean };

export async function listMembers(db: Db, ctx: TenantContext): Promise<Member[]> {
  assertCan(ctx.role, "data.view");
  const rows = await db
    .select({ userId: users.id, name: users.name, email: users.email, role: memberships.role, passwordHash: users.passwordHash })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.companyId, ctx.companyId))
    .orderBy(asc(users.name));
  return rows.map(({ passwordHash, ...r }) => ({ ...r, pending: passwordHash === null }));
}

function checkRole(role: string): Role {
  if (!(ROLES as readonly string[]).includes(role)) throw new UserError("Pick a role.");
  return role as Role;
}

// Adds a user to the company and emails them a link to set their password.
export async function addMember(db: Db, ctx: TenantContext, input: { name: string; email: string; role: string }) {
  assertCan(ctx.role, "team.manage");
  const name = input.name.trim();
  const email = normalizeEmail(input.email);
  const role = checkRole(input.role);
  if (!name) throw new UserError("Enter the person's name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("Enter a valid email address.");
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) throw new UserError("That email already has an account. Each person can belong to one company.");

  const userId = await db.transaction(async (tx) => {
    const [u] = await tx.insert(users).values({ email, name }).$returningId();
    await tx.insert(memberships).values({ companyId: ctx.companyId, userId: u.id, role });
    return u.id;
  });
  const [company] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, ctx.companyId));
  const [me] = await db.select({ name: users.name }).from(users).where(eq(users.id, ctx.userId));
  const emailed = await sendInvite(db, userId, company.name, me.name);
  return { userId, emailed };
}

async function memberInCompany(db: Db, ctx: TenantContext, userId: number) {
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.userId, userId)))
    .limit(1);
  if (!m) throw new NotFoundError("That person is not on your team.");
  return m;
}

async function otherOwners(db: Db, ctx: TenantContext, userId: number) {
  const rows = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.role, "owner"), ne(memberships.userId, userId)));
  return rows.length;
}

export async function changeRole(db: Db, ctx: TenantContext, userId: number, role: string) {
  assertCan(ctx.role, "team.manage");
  const newRole = checkRole(role);
  const m = await memberInCompany(db, ctx, userId);
  if (m.role === "owner" && newRole !== "owner" && (await otherOwners(db, ctx, userId)) === 0) {
    throw new UserError("A company needs at least one owner.");
  }
  await db.update(memberships).set({ role: newRole }).where(and(eq(memberships.id, m.id), eq(memberships.companyId, ctx.companyId)));
}

export async function removeMember(db: Db, ctx: TenantContext, userId: number) {
  assertCan(ctx.role, "team.manage");
  if (userId === ctx.userId) throw new ForbiddenError("You can't remove yourself.");
  const m = await memberInCompany(db, ctx, userId);
  if (m.role === "owner" && (await otherOwners(db, ctx, userId)) === 0) throw new UserError("A company needs at least one owner.");
  await deleteAllSessions(db, userId);
  // The user belongs only to this company, so their account goes with them.
  await db.delete(users).where(eq(users.id, userId));
}

export async function resendInvite(db: Db, ctx: TenantContext, userId: number) {
  assertCan(ctx.role, "team.manage");
  await memberInCompany(db, ctx, userId);
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (u.passwordHash) throw new UserError("This person has already set their password.");
  const [company] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, ctx.companyId));
  const [me] = await db.select({ name: users.name }).from(users).where(eq(users.id, ctx.userId));
  return sendInvite(db, userId, company.name, me.name);
}
