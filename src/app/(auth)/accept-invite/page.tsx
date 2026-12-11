import Link from "next/link";
import { getDb } from "@/db";
import { peekToken } from "@/server/accounts";
import { SetPasswordForm } from "@/components/set-password-form";

export default async function AcceptInvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const valid = token ? await peekToken(await getDb(), token, "invite") : null;
  if (!valid) {
    return (
      <div className="card stack">
        <h1>Invite expired</h1>
        <p>This invite link has expired or was already used. Ask the account owner to send a new one.</p>
        <Link className="btn secondary" href="/login">Go to sign in</Link>
      </div>
    );
  }
  return <SetPasswordForm token={token} purpose="invite" title={`Welcome, ${valid.name}`} intro={`Set a password for ${valid.email} to join your team.`} />;
}
