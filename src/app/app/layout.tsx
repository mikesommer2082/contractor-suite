import Link from "next/link";
import { requireUser } from "@/server/session";
import { logoutAction } from "@/app/(auth)/actions";
import { can } from "@/server/permissions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/app" className="brand">{user.companyName}</Link>
          <nav>
            <Link href="/app/estimates">Estimates</Link>
            <Link href="/app/customers">Customers</Link>
            <Link href="/app/items">Pricing</Link>
            <Link href="/app/items/manage">Item manager</Link>
            <Link href="/app/categories">Categories</Link>
            <Link href="/app/stores">Stores</Link>
            <Link href="/app/team">Team</Link>
            <Link href="/app/settings">Settings</Link>
          </nav>
          <form action={logoutAction}>
            <span className="note hide-sm" style={{ marginRight: 10 }}>{user.name}</span>
            <button className="btn small secondary" type="submit">Sign out</button>
          </form>
        </div>
      </header>
      <main className="page">
        {!user.emailVerified && can(user.role, "data.view") ? (
          <p className="banner">Please confirm your email address. <Link href="/app/settings">Resend the confirmation email</Link></p>
        ) : null}
        {children}
      </main>
    </>
  );
}
