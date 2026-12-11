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
        <p>
          <Link className="btn" href="/app/items">Open the pricing database</Link>
        </p>
        <p className="note">First time here? Pick your stores under <Link href="/app/stores">Stores</Link>, set markups under <Link href="/app/categories">Categories</Link>, then add or import items. Estimates and customers come next.</p>
      </div>
    </>
  );
}
