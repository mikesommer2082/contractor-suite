import Link from "next/link";
import { BrandLogo } from "@/components/brand-mark";

export default function Home() {
  return (
    <main className="page" style={{ maxWidth: 760, paddingTop: 64 }}>
      <BrandLogo width={420} />
      <h1 style={{ fontSize: "2.2rem", marginTop: 32 }}>Faster, more accurate bids for small general contractors</h1>
      <p style={{ fontSize: "1.15rem" }}>Build estimates from your own price list, with live prices from your local Home Depot, Lowe&apos;s and Menards, under your company&apos;s name and logo.</p>
      <div className="row" style={{ marginTop: 24 }}>
        <Link className="btn" href="/signup">Start free trial</Link>
        <Link className="btn secondary" href="/login">Sign in</Link>
      </div>
    </main>
  );
}
