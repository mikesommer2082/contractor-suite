import { BRAND } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="narrow">
      <div className="auth-brand">
        <BrandMark />
        <p>{BRAND.tagline}</p>
      </div>
      {children}
    </div>
  );
}
