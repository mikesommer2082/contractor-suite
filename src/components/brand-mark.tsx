import Link from "next/link";
import { BRAND } from "@/lib/brand";

export function BrandMark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="brandmark">
      <span className="chip">{BRAND.short}</span>
      {BRAND.name}
    </Link>
  );
}
