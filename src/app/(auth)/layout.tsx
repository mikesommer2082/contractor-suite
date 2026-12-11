import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="narrow">
      <p style={{ textAlign: "center", marginBottom: 24 }}>
        <Link href="/" style={{ fontWeight: 700, color: "var(--ink)", textDecoration: "none" }}>Contractor Financial Suite</Link>
      </p>
      {children}
    </div>
  );
}
