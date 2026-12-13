import Link from "next/link";
import { requireUser } from "@/server/session";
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
