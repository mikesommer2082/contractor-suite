"use client";

import { useActionState } from "react";
import { changePasswordAction, renameCompanyAction, resendVerificationAction } from "../actions";
import { Field, FormMessage, SubmitButton } from "@/components/forms";

export function CompanyForm({ name }: { name: string }) {
  const [state, action] = useActionState(renameCompanyAction, {});
  return (
    <form action={action} className="card stack">
      <h2>Company</h2>
      <FormMessage state={state} />
      <Field label="Company name" name="name" defaultValue={name} />
      <SubmitButton pendingText="Saving…">Save</SubmitButton>
    </form>
  );
}

export function PasswordForm() {
  const [state, action] = useActionState(changePasswordAction, {});
  return (
    <form action={action} className="card stack">
      <h2>Change password</h2>
      <FormMessage state={state} />
      <Field label="Current password" name="current" type="password" autoComplete="current-password" />
      <div className="grid2">
        <Field label="New password" name="next" type="password" autoComplete="new-password" hint="At least 10 characters." />
        <Field label="Type it again" name="confirm" type="password" autoComplete="new-password" />
      </div>
      <SubmitButton pendingText="Saving…">Change password</SubmitButton>
    </form>
  );
}

export function VerifyEmailForm() {
  const [state, action] = useActionState(resendVerificationAction, {});
  return (
    <form action={action} className="stack">
      <FormMessage state={state} />
      <SubmitButton className="btn small secondary" pendingText="Sending…">Resend confirmation email</SubmitButton>
    </form>
  );
}
