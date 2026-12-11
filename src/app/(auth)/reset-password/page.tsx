import Link from "next/link";
import { getDb } from "@/db";
import { peekToken } from "@/server/accounts";
import { SetPasswordForm } from "@/components/set-password-form";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const valid = token ? await peekToken(await getDb(), token, "reset") : null;
  if (!valid) {
    return (
      <div className="card stack">
        <h1>Link expired</h1>
        <p>This reset link has expired or was already used.</p>
        <Link className="btn" href="/forgot-password">Send a new link</Link>
      </div>
    );
  }
  return <SetPasswordForm token={token} purpose="reset" title="Choose a new password" intro={`For ${valid.email}`} />;
}
