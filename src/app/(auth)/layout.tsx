import { BrandLogo } from "@/components/brand-mark";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="narrow">
      <div className="auth-brand">
        <BrandLogo width={280} />
      </div>
      {children}
    </div>
  );
}
