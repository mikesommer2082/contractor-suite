import type { Retailer } from "@/db/schema";

export const RETAILER_LABEL: Record<Retailer, string> = {
  homedepot: "Home Depot",
  lowes: "Lowe's",
  menards: "Menards",
};

export const STORE_FINDER: Record<Retailer, string> = {
  homedepot: "https://www.homedepot.com/l/storeDirectory",
  lowes: "https://www.lowes.com/store",
  menards: "https://www.menards.com/main/storeLocator.html",
};

function parseUrl(url: string): URL | null {
  try {
    return new URL(url.trim());
  } catch {
    return null;
  }
}

export function retailerFromUrl(url: string): Retailer | null {
  const host = parseUrl(url)?.hostname.toLowerCase();
  if (!host) return null;
  if (host === "homedepot.com" || host.endsWith(".homedepot.com")) return "homedepot";
  if (host === "lowes.com" || host.endsWith(".lowes.com")) return "lowes";
  if (host === "menards.com" || host.endsWith(".menards.com")) return "menards";
  return null;
}

// Pulls the retailer's product number out of a product page link.
//  Home Depot: https://www.homedepot.com/p/<slug>/312528776 -> 312528776
//  Lowe's:     https://www.lowes.com/pd/<slug>/1000525943   -> 1000525943
//  Menards:    https://www.menards.com/main/.../p-1444451086746-c-13125.htm -> 1444451086746
export function productIdFromUrl(retailer: Retailer, url: string): string | null {
  const u = parseUrl(url);
  if (!u || retailerFromUrl(u.href) !== retailer) return null;
  const path = u.pathname;
  if (retailer === "homedepot") return path.match(/\/p\/(?:.*\/)?(\d{9})(?:\/|$)/)?.[1] ?? null;
  if (retailer === "lowes") return path.match(/\/pd\/(?:.*\/)?(\d{5,})(?:\/|$)/)?.[1] ?? null;
  return path.match(/p-(\d{6,})/)?.[1] ?? null;
}
