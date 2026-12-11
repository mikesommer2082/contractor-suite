"use client";

import { useActionState } from "react";
import { setPasswordAction } from "@/app/(auth)/actions";
import { Field, FormMessage, SubmitButton } from "./forms";

export function SetPasswordForm({ token, purpose, title, intro }: { token: string; purpose: "reset" | "invite"; title: string; intro?: string }) {
  const [state, action] = useActionState(setPasswordAction, {});
  return (
    <form action={action} className="card stack">
      <h1>{title}</h1>
      {intro ? <p className="note">{intro}</p> : null}
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="purpose" value={purpose} />
      <Field label="New password" name="password" type="password" autoComplete="new-password" hint="At least 10 characters." />
      <Field label="Type it again" name="confirm" type="password" autoComplete="new-password" />
      <SubmitButton className="btn wide" pendingText="Saving…">Save password and sign in</SubmitButton>
    </form>
  );
}
