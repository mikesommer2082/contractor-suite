import Link from "next/link";
import { BRAND } from "@/lib/brand";

// Small mark (icon + name) for footers.
export function BrandMark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="brandmark">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/costwell-icon.png" alt="" width={20} height={20} />
      {BRAND.name}
    </Link>
  );
}

// The full logo, for the home and sign-in pages.
export function BrandLogo({ width = 300, href = "/" }: { width?: number; href?: string }) {
  return (
    <Link href={href} className="brandlogo" aria-label={BRAND.name}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/costwell-logo.png" alt={`${BRAND.name}: ${BRAND.tagline}`} width={width} height={Math.round((width * 287) / 978)} style={{ maxWidth: "100%", height: "auto" }} />
    </Link>
  );
}
