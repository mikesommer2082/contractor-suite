import { and, eq, gt, isNull, lt } from "drizzle-orm";
import type { Db } from "@/db";
import { companies, emailTokens, memberships, sessions, users, type Role } from "@/db/schema";
import { hashPassword, passwordProblem, verifyPassword } from "./password";
import { hashToken, newToken } from "./tokens";
import { UserError } from "./errors";
import { appUrl, sendMail } from "./mail";

// Account logic with no Next.js dependencies, so it can be tested directly.

export const SESSION_DAYS = 30;
const VERIFY_HOURS = 72;
const RESET_HOURS = 2;
const INVITE_DAYS = 7;

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function validEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function hoursFromNow(h: number) {
  return new Date(Date.now() + h * 3600_000);
}

export type SignUpInput = { companyName: string; name: string; email: string; password: string };

// Creates a company with its first user as owner. Returns the new user id.
export async function signUp(db: Db, input: SignUpInput): Promise<{ userId: number; companyId: number }> {
  const companyName = input.companyName.trim();
  const name = input.name.trim();
  const email = normalizeEmail(input.email);
  if (!companyName) throw new UserError("Enter your company name.");
  if (!name) throw new UserError("Enter your name.");
  if (!validEmail(email)) throw new UserError("Enter a valid email address.");
  const problem = passwordProblem(input.password);
  if (problem) throw new UserError(problem);

  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing.length) throw new UserError("An account with that email already exists. Try signing in.");

  const passwordHash = await hashPassword(input.password);
  const result = await db.transaction(async (tx) => {
    const [c] = await tx.insert(companies).values({ name: companyName }).$returningId();
    const [u] = await tx.insert(users).values({ email, name, passwordHash }).$returningId();
    await tx.insert(memberships).values({ companyId: c.id, userId: u.id, role: "owner" });
    return { userId: u.id, companyId: c.id };
  });
  await sendVerification(db, result.userId);
  return result;
}

// Returns the user id when the email and password match, otherwise null.
export async function checkLogin(db: Db, email: string, password: string): Promise<number | null> {
  const [u] = await db.select().from(users).where(eq(users.email, normalizeEmail(email))).limit(1);
  // Hash anyway when the user doesn't exist, so timing doesn't reveal which emails exist.
  const ok = await verifyPassword(password, u?.passwordHash ?? "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA");
  return u && ok ? u.id : null;
}

// ---- Sessions ----

export async function createSession(db: Db, userId: number): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const expiresAt = hoursFromNow(SESSION_DAYS * 24);
  await db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt });
  // Tidy up this user's expired sessions.
  await db.delete(sessions).where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, new Date())));
  return { token, expiresAt };
}

export type SessionUser = {
  userId: number;
  name: string;
  email: string;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
  companyId: number;
  companyName: string;
  role: Role;
};

export async function userForSessionToken(db: Db, token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const rows = await db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      isPlatformAdmin: users.isPlatformAdmin,
      companyId: memberships.companyId,
      companyName: companies.name,
      role: memberships.role,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(memberships, eq(memberships.userId, users.id))
    .innerJoin(companies, eq(companies.id, memberships.companyId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  const { emailVerifiedAt, ...rest } = r;
  return { ...rest, emailVerified: emailVerifiedAt !== null };
}

export async function deleteSession(db: Db, token: string | undefined) {
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

export async function deleteAllSessions(db: Db, userId: number) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

// ---- One-time email links ----

type Purpose = "verify" | "reset" | "invite";

async function issueToken(db: Db, userId: number, purpose: Purpose, hours: number): Promise<string> {
  // Only the newest link of each kind works.
  await db.delete(emailTokens).where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose)));
  const token = newToken();
  await db.insert(emailTokens).values({ tokenHash: hashToken(token), userId, purpose, expiresAt: hoursFromNow(hours) });
  return token;
}

// Marks a link used and returns its user id, or null if it's unknown, used or expired.
export async function consumeToken(db: Db, token: string, purpose: Purpose): Promise<number | null> {
  const [row] = await db
    .select()
    .from(emailTokens)
    .where(and(eq(emailTokens.tokenHash, hashToken(token)), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, new Date())))
    .limit(1);
  if (!row) return null;
  const res = await db.update(emailTokens).set({ usedAt: new Date() }).where(and(eq(emailTokens.id, row.id), isNull(emailTokens.usedAt)));
  if (res[0].affectedRows !== 1) return null;
  return row.userId;
}

export async function peekToken(db: Db, token: string, purpose: Purpose): Promise<{ userId: number; email: string; name: string } | null> {
  const [row] = await db
    .select({ userId: users.id, email: users.email, name: users.name })
    .from(emailTokens)
    .innerJoin(users, eq(users.id, emailTokens.userId))
    .where(and(eq(emailTokens.tokenHash, hashToken(token)), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

export async function sendVerification(db: Db, userId: number): Promise<boolean> {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u || u.emailVerifiedAt) return false;
  const token = await issueToken(db, userId, "verify", VERIFY_HOURS);
  return sendMail(
    u.email,
    "Confirm your email for Contractor Financial Suite",
    `Hi ${u.name},\n\nConfirm your email address by opening this link:\n${appUrl(`/verify-email?token=${token}`)}\n\nThe link works for ${VERIFY_HOURS} hours.`,
  );
}

export async function verifyEmail(db: Db, token: string): Promise<boolean> {
  const userId = await consumeToken(db, token, "verify");
  if (!userId) return false;
  await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId));
  return true;
}

// Always behaves the same whether or not the email exists.
export async function requestPasswordReset(db: Db, email: string): Promise<void> {
  const [u] = await db.select().from(users).where(eq(users.email, normalizeEmail(email))).limit(1);
  if (!u || !u.passwordHash) return;
  const token = await issueToken(db, u.id, "reset", RESET_HOURS);
  await sendMail(
    u.email,
    "Reset your Contractor Financial Suite password",
    `Hi ${u.name},\n\nSomeone asked to reset your password. If it was you, open this link:\n${appUrl(`/reset-password?token=${token}`)}\n\nThe link works for ${RESET_HOURS} hours. If you didn't ask, ignore this email.`,
  );
}

// Sets a new password from a reset or invite link. Signs out all old sessions.
export async function setPasswordWithToken(db: Db, token: string, purpose: "reset" | "invite", password: string): Promise<number> {
  const problem = passwordProblem(password);
  if (problem) throw new UserError(problem);
  const userId = await consumeToken(db, token, purpose);
  if (!userId) throw new UserError("This link has expired or was already used. Ask for a new one.");
  // Opening a link sent to the address proves the user owns it.
  await db.update(users).set({ passwordHash: await hashPassword(password), emailVerifiedAt: new Date() }).where(eq(users.id, userId));
  await deleteAllSessions(db, userId);
  return userId;
}

export async function changePassword(db: Db, userId: number, current: string, next: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u || !(await verifyPassword(current, u.passwordHash))) throw new UserError("Your current password is not correct.");
  const problem = passwordProblem(next);
  if (problem) throw new UserError(problem);
  await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, userId));
}

export async function sendInvite(db: Db, userId: number, companyName: string, invitedBy: string): Promise<boolean> {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u) return false;
  const token = await issueToken(db, userId, "invite", INVITE_DAYS * 24);
  return sendMail(
    u.email,
    `${invitedBy} added you to ${companyName}`,
    `Hi ${u.name},\n\n${invitedBy} added you to ${companyName} on Contractor Financial Suite.\nSet your password and sign in here:\n${appUrl(`/accept-invite?token=${token}`)}\n\nThe link works for ${INVITE_DAYS} days.`,
  );
}
