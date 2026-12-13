import type { Metadata } from "next";
import "./globals.css";
import { BRAND } from "@/lib/brand";
import { Splash } from "@/components/splash";

export const metadata: Metadata = {
  title: BRAND.name,
  description: BRAND.tagline,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Splash />
        {children}
      </body>
    </html>
  );
}
