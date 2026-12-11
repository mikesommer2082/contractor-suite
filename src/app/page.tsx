import Link from "next/link";

export default function Home() {
  return (
    <main className="page" style={{ maxWidth: 760, paddingTop: 64 }}>
      <h1 style={{ fontSize: "2rem" }}>Contractor Financial Suite</h1>
      <p style={{ fontSize: "1.15rem" }}>Pricing, estimates and billing for general contractors, with live prices from your local Home Depot, Lowe&apos;s and Menards.</p>
      <div className="row" style={{ marginTop: 24 }}>
        <Link className="btn" href="/signup">Start free trial</Link>
        <Link className="btn secondary" href="/login">Sign in</Link>
      </div>
    </main>
  );
}
