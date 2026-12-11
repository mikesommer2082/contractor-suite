import { requireUser } from "@/server/session";
import { can } from "@/server/permissions";
import { CompanyForm, PasswordForm, VerifyEmailForm } from "./settings-forms";

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <>
      <h1>Settings</h1>
      {can(user.role, "company.edit") ? <CompanyForm name={user.companyName} /> : null}
      <div className="card stack">
        <h2>Your account</h2>
        <p>{user.name} · {user.email} {user.emailVerified ? <span className="pill">Confirmed</span> : <span className="pill">Not confirmed</span>}</p>
        {!user.emailVerified ? <VerifyEmailForm /> : null}
      </div>
      <PasswordForm />
    </>
  );
}
