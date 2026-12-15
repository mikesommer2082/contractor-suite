import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { createSession, deleteSession, userForSessionToken, SESSION_DAYS, type SessionUser } from "./accounts";
import type { TenantContext } from "./context";
import { getBillingState, type BillingState } from "./billing";

const COOKIE = "cs_session";

// The signed-in user for this request, or null. Cached for the request.
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  return userForSessionToken(await getDb(), token);
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

// The company's subscription state for this request.
export const getBilling = cache(async (companyId: number): Promise<BillingState> => getBillingState(await getDb(), companyId));

// The tenant context for company-scoped data. The company comes from the session only.
// locked = the subscription isn't active, so changes are refused (read-only mode).
export async function requireContext(): Promise<{ user: SessionUser; ctx: TenantContext }> {
  const user = await requireUser();
  const billing = await getBilling(user.companyId);
  return { user, ctx: { userId: user.userId, companyId: user.companyId, role: user.role, locked: billing.locked } };
}

export async function startSession(userId: number) {
  const { token, expiresAt } = await createSession(await getDb(), userId);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

export async function endSession() {
  const jar = await cookies();
  await deleteSession(await getDb(), jar.get(COOKIE)?.value);
  jar.delete(COOKIE);
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}
