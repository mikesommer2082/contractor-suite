import { getDb, type Db } from "@/db";
import { signUp } from "@/server/accounts";
import type { TenantContext } from "@/server/context";
import { addMember } from "@/server/team";
import { memberships, users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { hashPassword } from "@/server/password";

process.env.DB_HOST ||= process.env.TEST_DB_HOST || "127.0.0.1";
process.env.DB_USER ||= process.env.TEST_DB_USER || "suite";
process.env.DB_PASSWORD ||= process.env.TEST_DB_PASSWORD || "suitepass";
process.env.DB_NAME ||= process.env.TEST_DB_NAME || "suite_test";

export async function db(): Promise<Db> {
  return getDb();
}

let n = 0;
export function uniqueEmail(prefix = "user") {
  return `${prefix}.${Date.now()}.${n++}@example.com`;
}

// Creates a company with an owner and returns the owner's context.
export async function newCompany(name = "Test Co"): Promise<TenantContext & { email: string }> {
  const email = uniqueEmail("owner");
  const { userId, companyId } = await signUp(await db(), { companyName: name, name: "Owner", email, password: "correct horse battery" });
  return { userId, companyId, role: "owner", email };
}

// Adds a member with the given role and returns their context.
export async function newMember(owner: TenantContext, role: "owner" | "estimator" | "viewer"): Promise<TenantContext> {
  const d = await db();
  const { userId } = await addMember(d, owner, { name: `${role} person`, email: uniqueEmail(role), role });
  await d.update(users).set({ passwordHash: await hashPassword("member password 1") }).where(eq(users.id, userId));
  const [m] = await d.select().from(memberships).where(eq(memberships.userId, userId));
  return { userId, companyId: m.companyId, role: m.role };
}
