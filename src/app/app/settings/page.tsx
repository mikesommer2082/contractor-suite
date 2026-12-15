import { requireUser } from "@/server/session";
import { can } from "@/server/permissions";
import { CompanyForm, PasswordForm, VerifyEmailForm } from "./settings-forms";
import { CompanyDetailsForm } from "./company-details-form";
import { getDb } from "@/db";
import { getBranding, getCompanyProfile } from "@/server/company";
import { LogoForm, ThemeForm } from "./look-forms";
import { DEFAULT_THEME } from "@/lib/themes";

export default async function SettingsPage() {
  const user = await requireUser();
  const owner = can(user.role, "company.edit");
  const ctx = { userId: user.userId, companyId: user.companyId, role: user.role };
  const p = owner ? await getCompanyProfile(await getDb(), ctx) : null;
  const look = owner ? await getBranding(await getDb(), ctx) : null;
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Settings</h1>
        {owner ? <a className="btn secondary" href="/app/billing">Billing and subscription</a> : null}
      </div>
      {owner ? <CompanyForm name={user.companyName} /> : null}
      {look ? (
        <>
          <ThemeForm current={look.theme ?? DEFAULT_THEME} />
          <LogoForm logoVersion={look.logoVersion} />
        </>
      ) : null}
      {p ? (
        <CompanyDetailsForm
          details={{
            address: p.address ?? "", phone: p.phone ?? "", email: p.email ?? "",
            tax: p.defaultTaxBp ? String(p.defaultTaxBp / 100) : "",
            laborRate: p.defaultLaborRateCents === null ? "" : (p.defaultLaborRateCents / 100).toFixed(2),
            terms: p.estimateTerms ?? "",
            invoiceTerms: p.invoiceTerms ?? "",
            dueDays: String(p.invoiceDueDays ?? 30),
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
