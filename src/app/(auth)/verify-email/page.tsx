import Link from "next/link";
import { getDb } from "@/db";
import { verifyEmail } from "@/server/accounts";

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const ok = token ? await verifyEmail(await getDb(), token) : false;
  return (
    <div className="card stack">
      <h1>{ok ? "Email confirmed" : "Link expired"}</h1>
      <p>{ok ? "Thanks, your email address is confirmed." : "This link has expired or was already used. You can send a new one from Settings after signing in."}</p>
      <Link className="btn" href="/app">Continue</Link>
    </div>
  );
}
