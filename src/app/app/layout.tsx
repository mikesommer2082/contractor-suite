import Link from "next/link";
import { getBilling, requireUser } from "@/server/session";
import { logoutAction } from "@/app/(auth)/actions";
import { can } from "@/server/permissions";
import { getDb } from "@/db";
import { getBranding } from "@/server/company";
import { themeStyle } from "@/lib/themes";
import { BRAND } from "@/lib/brand";
import { MainNav } from "@/components/main-nav";
import { BrandMark } from "@/components/brand-mark";

function initials(name: string) {
  const words = name.replace(/\b(llc|inc|co|ltd|corp)\b\.?/gi, "").split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const b = await getBranding(await getDb(), { userId: user.userId, companyId: user.companyId, role: user.role });
  const contact = [b.phone, b.email].filter(Boolean).join(" · ");
  const billing = await getBilling(user.companyId);
  const owner = can(user.role, "billing.manage");
  const fix = owner ? <Link href="/app/billing">Go to Billing</Link> : <span>Ask an owner of your company to fix this under Billing.</span>;
  return (
    <div className="theme-root" style={themeStyle(b.theme)}>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-row">
            <Link href="/app" className="biz">
              {b.logoVersion ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="biz-logo" src={`/api/logo?v=${b.logoVersion}`} alt={`${user.companyName} logo`} />
              ) : <span className="biz-mark" aria-hidden>{initials(user.companyName)}</span>}
              <span style={{ minWidth: 0 }}>
                <span className="biz-name" style={{ display: "block" }}>{user.companyName}</span>
                {contact || b.address ? <span className="biz-sub hide-sm" style={{ display: "block" }}>{[b.address, contact].filter(Boolean).join(" · ")}</span> : null}
              </span>
            </Link>
            <form action={logoutAction} className="whoami">
              <span className="hide-sm">{user.name}</span>
              <button className="btn small" type="submit">Sign out</button>
            </form>
          </div>
          <MainNav />
        </div>
      </header>
      <main className="page">
        {!user.emailVerified && can(user.role, "data.view") ? (
          <p className="banner">Please confirm your email address. <Link href="/app/settings">Resend the confirmation email</Link></p>
        ) : null}
        {billing.locked ? (
          <p className="banner" role="alert" style={{ background: "var(--danger-soft)", borderColor: "var(--danger)" }}>
            <strong>{billing.lockReason}</strong> {BRAND.name} is read-only until the subscription is active: you can still view and print everything. {fix}
          </p>
        ) : billing.enabled && !billing.free && billing.onTrial ? (
          <p className="banner">
            Free trial: {billing.trialDaysLeft} day{billing.trialDaysLeft === 1 ? "" : "s"} left.{" "}
            {owner ? <Link href="/app/billing">Subscribe</Link> : null}
          </p>
        ) : billing.enabled && billing.pastDue && billing.graceEndsAt ? (
          <p className="banner" role="alert">
            Your last payment didn&apos;t go through. Update the card by {billing.graceEndsAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })} to keep editing. {fix}
          </p>
        ) : null}
        {children}
      </main>
      <footer className="appfoot">
        <div className="appfoot-inner">
          <span>Powered by <BrandMark href="/app" /></span>
          <span className="hide-sm">{BRAND.tagline}</span>
        </div>
      </footer>
    </div>
  );
}
