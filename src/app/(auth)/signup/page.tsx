"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signUpAction } from "../actions";
import { Field, FormMessage, SubmitButton } from "@/components/forms";

export default function SignUpPage() {
  const [state, action] = useActionState(signUpAction, {});
  return (
    <form action={action} className="card stack">
      <h1>Start your free trial</h1>
      <FormMessage state={state} />
      <Field label="Company name" name="companyName" autoComplete="organization" defaultValue={state.values?.companyName} />
      <Field label="Your name" name="name" autoComplete="name" defaultValue={state.values?.name} />
      <Field label="Email" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} />
      <Field label="Password" name="password" type="password" autoComplete="new-password" hint="At least 10 characters." />
      <SubmitButton className="btn wide" pendingText="Creating your account…">Create account</SubmitButton>
      <p className="note">Already have an account? <Link href="/login">Sign in</Link></p>
    </form>
  );
}
