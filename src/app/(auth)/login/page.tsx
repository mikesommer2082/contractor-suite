"use client";

import Link from "next/link";
import { useActionState } from "react";
import { loginAction } from "../actions";
import { Field, FormMessage, SubmitButton } from "@/components/forms";

export default function LoginPage() {
  const [state, action] = useActionState(loginAction, {});
  return (
    <form action={action} className="card stack">
      <h1>Sign in</h1>
      <FormMessage state={state} />
      <Field label="Email" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} />
      <Field label="Password" name="password" type="password" autoComplete="current-password" />
      <SubmitButton className="btn wide" pendingText="Signing in…">Sign in</SubmitButton>
      <p className="note"><Link href="/forgot-password">Forgot your password?</Link></p>
      <p className="note">New here? <Link href="/signup">Start a free trial</Link></p>
    </form>
  );
}
