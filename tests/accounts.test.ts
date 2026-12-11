import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { db, newCompany, uniqueEmail } from "./helpers";
import {
  signUp, checkLogin, createSession, userForSessionToken, deleteSession,
  requestPasswordReset, setPasswordWithToken, consumeToken, verifyEmail, changePassword,
} from "@/server/accounts";
import { emailTokens, users, sessions } from "@/db/schema";
import { hashToken, newToken } from "@/server/tokens";

describe("sign-up and login", () => {
  it("creates a company with the first user as owner", async () => {
    const d = await db();
    const email = uniqueEmail();
    const { userId, companyId } = await signUp(d, { companyName: "Acme Builders", name: "Mike", email: email.toUpperCase(), password: "long enough pw" });
    expect(await checkLogin(d, email, "long enough pw")).toBe(userId);
    const { token } = await createSession(d, userId);
    const me = await userForSessionToken(d, token);
    expect(me).toMatchObject({ userId, companyId, role: "owner", companyName: "Acme Builders", emailVerified: false });
  });

  it("rejects a wrong password, unknown email, short password and duplicate email", async () => {
    const d = await db();
    const owner = await newCompany();
    expect(await checkLogin(d, owner.email, "wrong password!!")).toBeNull();
    expect(await checkLogin(d, "nobody@example.com", "whatever12345")).toBeNull();
    await expect(signUp(d, { companyName: "X", name: "Y", email: uniqueEmail(), password: "short" })).rejects.toThrow(/at least/);
    await expect(signUp(d, { companyName: "X", name: "Y", email: owner.email, password: "long enough pw" })).rejects.toThrow(/already exists/);
  });

  it("ends a session on logout and ignores unknown or expired tokens", async () => {
    const d = await db();
    const owner = await newCompany();
    const { token } = await createSession(d, owner.userId);
    expect(await userForSessionToken(d, token)).not.toBeNull();
    await deleteSession(d, token);
    expect(await userForSessionToken(d, token)).toBeNull();
    expect(await userForSessionToken(d, newToken())).toBeNull();
    const expired = newToken();
    await d.insert(sessions).values({ tokenHash: hashToken(expired), userId: owner.userId, expiresAt: new Date(Date.now() - 1000) });
    expect(await userForSessionToken(d, expired)).toBeNull();
  });
});

describe("email links", () => {
  async function issueKnownToken(userId: number, purpose: "verify" | "reset" | "invite") {
    const d = await db();
    const token = newToken();
    await d.delete(emailTokens).where(eq(emailTokens.userId, userId));
    await d.insert(emailTokens).values({ tokenHash: hashToken(token), userId, purpose, expiresAt: new Date(Date.now() + 3600_000) });
    return token;
  }

  it("verifies an email once", async () => {
    const d = await db();
    const owner = await newCompany();
    const token = await issueKnownToken(owner.userId, "verify");
    expect(await verifyEmail(d, token)).toBe(true);
    expect(await verifyEmail(d, token)).toBe(false);
    const [u] = await d.select().from(users).where(eq(users.id, owner.userId));
    expect(u.emailVerifiedAt).not.toBeNull();
  });

  it("resets a password, signs out old sessions, and the link works only once", async () => {
    const d = await db();
    const owner = await newCompany();
    await requestPasswordReset(d, owner.email);
    const { token: sessionToken } = await createSession(d, owner.userId);
    const token = await issueKnownToken(owner.userId, "reset");
    await setPasswordWithToken(d, token, "reset", "brand new password");
    expect(await checkLogin(d, owner.email, "brand new password")).toBe(owner.userId);
    expect(await userForSessionToken(d, sessionToken)).toBeNull();
    await expect(setPasswordWithToken(d, token, "reset", "another password")).rejects.toThrow(/expired|used/);
  });

  it("does not accept a link for a different purpose or an expired link", async () => {
    const d = await db();
    const owner = await newCompany();
    const token = await issueKnownToken(owner.userId, "verify");
    expect(await consumeToken(d, token, "reset")).toBeNull();
    const old = newToken();
    await d.insert(emailTokens).values({ tokenHash: hashToken(old), userId: owner.userId, purpose: "reset", expiresAt: new Date(Date.now() - 1000) });
    expect(await consumeToken(d, old, "reset")).toBeNull();
  });

  it("changes a password only with the current one", async () => {
    const d = await db();
    const owner = await newCompany();
    await expect(changePassword(d, owner.userId, "not it at all", "new password 123")).rejects.toThrow(/not correct/);
    await changePassword(d, owner.userId, "correct horse battery", "new password 123");
    expect(await checkLogin(d, owner.email, "new password 123")).toBe(owner.userId);
  });
});
