import Link from "next/link";
import { requireUser } from "@/server/session";

const ROLE_LABEL = { owner: "Owner", estimator: "Estimator", viewer: "Viewer" } as const;

export default async function AppHome() {
  const user = await requireUser();
  return (
    <>
      <h1>Welcome, {user.name.split(" ")[0]}</h1>
      <div className="card stack">
        <p>You&apos;re signed in to <strong>{user.companyName}</strong> as <span className="pill">{ROLE_LABEL[user.role]}</span>.</p>
        <p className="row">
          <Link className="btn" href="/app/estimates">Estimates</Link>
          <Link className="btn secondary" href="/app/customers">Customers</Link>
          <Link className="btn secondary" href="/app/items">Pricing database</Link>
        </p>
        <p className="note">First time here? Pick your stores under <Link href="/app/stores">Stores</Link>, set markups under <Link href="/app/categories">Categories</Link>, add your items, and put your address, sales tax and labor rate under <Link href="/app/settings">Settings</Link> so they appear on estimates.</p>
      </div>
    </>
  );
}
