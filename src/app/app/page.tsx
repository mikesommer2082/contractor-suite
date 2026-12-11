import { requireUser } from "@/server/session";

const ROLE_LABEL = { owner: "Owner", estimator: "Estimator", viewer: "Viewer" } as const;

export default async function AppHome() {
  const user = await requireUser();
  return (
    <>
      <h1>Welcome, {user.name.split(" ")[0]}</h1>
      <div className="card stack">
        <p>You&apos;re signed in to <strong>{user.companyName}</strong> as <span className="pill">{ROLE_LABEL[user.role]}</span>.</p>
        <p className="note">The pricing database, estimates and customers are coming next. For now you can manage your team and company settings.</p>
      </div>
    </>
  );
}
