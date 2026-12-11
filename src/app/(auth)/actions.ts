"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { checkLogin, requestPasswordReset, setPasswordWithToken, signUp } from "@/server/accounts";
import { startSession, endSession, clientIp } from "@/server/session";
import { errorState, field, type FormState } from "@/server/form";
import { tooManyAttempts } from "@/server/rate-limit";

export async function signUpAction(_: FormState, form: FormData): Promise<FormState> {
  const values = { companyName: field(form, "companyName"), name: field(form, "name"), email: field(form, "email") };
  if (tooManyAttempts(`signup:${await clientIp()}`, 10, 3600_000)) return { error: "Too many sign-ups from this connection. Try again later.", values };
  try {
    const { userId } = await signUp(await getDb(), { ...values, password: field(form, "password") });
    await startSession(userId);
  } catch (err) {
    return errorState(err, values);
  }
  redirect("/app");
}

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email");
  const ip = await clientIp();
  if (tooManyAttempts(`login:${ip}`, 20, 15 * 60_000) || tooManyAttempts(`login:${email.toLowerCase()}`, 8, 15 * 60_000)) {
    return { error: "Too many sign-in attempts. Wait 15 minutes and try again.", values: { email } };
  }
  try {
    const userId = await checkLogin(await getDb(), email, field(form, "password"));
    if (!userId) return { error: "That email and password don't match.", values: { email } };
    await startSession(userId);
  } catch (err) {
    return errorState(err, { email });
  }
  redirect("/app");
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}

export async function forgotPasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email");
  if (tooManyAttempts(`reset:${await clientIp()}`, 5, 3600_000)) return { error: "Too many requests. Try again later." };
  try {
    await requestPasswordReset(await getDb(), email);
  } catch (err) {
    return errorState(err);
  }
  return { ok: "If that email has an account, we've sent a link to reset the password. Check your inbox." };
}

export async function setPasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const purpose = field(form, "purpose") === "invite" ? "invite" : "reset";
  const password = field(form, "password");
  if (password !== field(form, "confirm")) return { error: "The two passwords don't match." };
  try {
    const userId = await setPasswordWithToken(await getDb(), field(form, "token"), purpose, password);
    await startSession(userId);
  } catch (err) {
    return errorState(err);
  }
  redirect("/app");
}
