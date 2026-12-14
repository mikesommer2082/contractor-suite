"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS: [string, string][] = [
  ["/app/estimates", "Estimates"],
  ["/app/invoices", "Invoices"],
  ["/app/customers", "Customers"],
  ["/app/items", "Pricing"],
  ["/app/assemblies", "Assemblies"],
  ["/app/categories", "Categories"],
  ["/app/stores", "Stores"],
  ["/app/team", "Team"],
  ["/app/settings", "Settings"],
];

export function MainNav() {
  const path = usePathname();
  return (
    <nav className="mainnav" aria-label="Main">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={path === href || path.startsWith(href + "/") ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
