"use client";

import Link from "next/link";
import { useActionState } from "react";
import { forgotPasswordAction } from "../actions";
import { Field, FormMessage, SubmitButton } from "@/components/forms";

export default function ForgotPasswordPage() {
  const [state, action] = useActionState(forgotPasswordAction, {});
  return (
    <form action={action} className="card stack">
      <h1>Reset your password</h1>
      <p className="note">Enter your email and we&apos;ll send you a link to set a new password.</p>
      <FormMessage state={state} />
      <Field label="Email" name="email" type="email" autoComplete="email" />
      <SubmitButton className="btn wide" pendingText="Sending…">Send reset link</SubmitButton>
      <p className="note"><Link href="/login">Back to sign in</Link></p>
    </form>
  );
}
