import { requireUser } from "@/server/session";
import { can } from "@/server/permissions";
import { CompanyForm, PasswordForm, VerifyEmailForm } from "./settings-forms";
import { CompanyDetailsForm } from "./company-details-form";
import { getDb } from "@/db";
import { getCompanyProfile } from "@/server/company";

export default async function SettingsPage() {
  const user = await requireUser();
  const owner = can(user.role, "company.edit");
  const p = owner ? await getCompanyProfile(await getDb(), { userId: user.userId, companyId: user.companyId, role: user.role }) : null;
  return (
    <>
      <h1>Settings</h1>
      {owner ? <CompanyForm name={user.companyName} /> : null}
      {p ? (
        <CompanyDetailsForm
          details={{
            address: p.address ?? "", phone: p.phone ?? "", email: p.email ?? "",
            tax: p.defaultTaxBp ? String(p.defaultTaxBp / 100) : "",
            laborRate: p.defaultLaborRateCents === null ? "" : (p.defaultLaborRateCents / 100).toFixed(2),
            terms: p.estimateTerms ?? "",
          }}
        />
      ) : null}
      <div className="card stack">
        <h2>Your account</h2>
        <p>{user.name} · {user.email} {user.emailVerified ? <span className="pill">Confirmed</span> : <span className="pill">Not confirmed</span>}</p>
        {!user.emailVerified ? <VerifyEmailForm /> : null}
      </div>
      <PasswordForm />
    </>
  );
}
