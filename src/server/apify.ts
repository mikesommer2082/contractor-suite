import type { Retailer } from "@/db/schema";

// Talks to Apify, which reads store prices for us. One Apify account (the
// platform's, token in APIFY_TOKEN) serves every company; each company's usage
// is recorded as lookups so it can be billed to them.

export type RunInfo = { id: string; status: string; defaultDatasetId: string; usageTotalUsd?: number | null };

export interface ApifyApi {
  startRun(actor: string, input: unknown, opts: { webhookUrl?: string; maxTotalChargeUsd?: number }): Promise<RunInfo>;
  getRun(runId: string): Promise<RunInfo>;
  getItems(datasetId: string): Promise<Record<string, unknown>[]>;
}

export const FINISHED_OK = "SUCCEEDED";
export const FINISHED_BAD = ["FAILED", "ABORTED", "TIMED-OUT"];

export function apifyConfigured() {
  return Boolean(process.env.APIFY_TOKEN);
}

export function realApify(token = process.env.APIFY_TOKEN ?? ""): ApifyApi {
  const base = "https://api.apify.com/v2";
  async function call(path: string, init?: RequestInit) {
    const res = await fetch(base + path, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Apify ${res.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  return {
    async startRun(actor, input, opts) {
      const q = new URLSearchParams();
      if (opts.maxTotalChargeUsd) q.set("maxTotalChargeUsd", opts.maxTotalChargeUsd.toFixed(2));
      if (opts.webhookUrl) {
        const hooks = [{ eventTypes: ["ACTOR.RUN.SUCCEEDED", "ACTOR.RUN.FAILED", "ACTOR.RUN.ABORTED", "ACTOR.RUN.TIMED_OUT"], requestUrl: opts.webhookUrl }];
        q.set("webhooks", Buffer.from(JSON.stringify(hooks)).toString("base64"));
      }
      const body = await call(`/acts/${encodeURIComponent(actor)}/runs?${q}`, { method: "POST", body: JSON.stringify(input) });
      return body.data as RunInfo;
    },
    async getRun(runId) {
      const body = await call(`/actor-runs/${encodeURIComponent(runId)}`);
      return body.data as RunInfo;
    },
    async getItems(datasetId) {
      return (await call(`/datasets/${encodeURIComponent(datasetId)}/items?clean=true&format=json`)) as Record<string, unknown>[];
    },
  };
}

// ---- Per-retailer actors: what to send and how to read the results ----

export type PriceRow = { productId: string; priceCents: number | null; regularPriceCents: number | null; inStock: boolean | null; storeNumber: string | null; sku?: string | null };

// The store's own item number, from whichever field the actor uses for it.
// (Field names vary by actor; unknown ones are simply left blank.)
function sku(r: Record<string, unknown>, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = str(r[k]);
    if (v && /^[A-Za-z0-9-]{1,40}$/.test(v.trim())) return v.trim();
  }
  return null;
}

type ActorSpec = {
  actor: string;
  input(productIds: string[], store: { storeNumber: string | null; zip: string | null }): unknown;
  read(row: Record<string, unknown>, wanted: Set<string>): PriceRow | null;
  // Our cost estimate in micro-dollars (1,000,000 = $1).
  estimateMicros(count: number): number;
};

function cents(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

function str(v: unknown): string | null {
  return v === null || v === undefined || v === "" ? null : String(v);
}

function bool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

// Find which requested product a result row is for.
function matchId(wanted: Set<string>, ...candidates: unknown[]): string | null {
  for (const c of candidates) {
    const s = str(c);
    if (!s) continue;
    if (wanted.has(s)) return s;
    for (const w of wanted) if (s.includes(`/${w}`) || s.includes(`p-${w}`)) return w;
  }
  return null;
}

export const ACTORS: Record<Retailer, ActorSpec> = {
  homedepot: {
    actor: process.env.APIFY_HOMEDEPOT_ACTOR || "scrapebench~home-depot-product-price-store-stock-scraper",
    input: (ids, s) => ({
      itemIds: ids,
      ...(s.storeNumber ? { stores: [s.storeNumber.padStart(4, "0")] } : { zipCodes: [s.zip] }),
      maxResults: ids.length,
      includeDetails: false,
      includeReviews: false,
    }),
    read: (r, wanted) => {
      const id = matchId(wanted, r.item_id, r.item_number, r.product_url);
      if (!id) return null;
      return {
        productId: id, priceCents: cents(r.price), regularPriceCents: cents(r.was_price), inStock: bool(r.in_stock), storeNumber: str(r.store_number),
        sku: sku(r, "store_sku", "store_sku_number", "storeSku", "storeSkuNumber", "sku"),
      };
    },
    estimateMicros: (n) => 10_000 + 3_000 * n,
  },
  lowes: {
    actor: process.env.APIFY_LOWES_ACTOR || "vant47~lowes-scraper",
    input: (ids, s) => ({
      productIds: ids,
      ...(s.storeNumber ? { storeIds: [s.storeNumber] } : { locations: [s.zip] }),
      maxItems: ids.length,
      includeDetails: false,
    }),
    read: (r, wanted) => {
      if (r.recordType && r.recordType !== "PRODUCT") return null;
      const id = matchId(wanted, r.productId, r.url, r.sourceUrl);
      if (!id) return null;
      return {
        productId: id, priceCents: cents(r.price), regularPriceCents: cents(r.regularPrice), inStock: bool(r.inStock), storeNumber: str(r.storeId),
        sku: sku(r, "itemNumber", "item_number", "itemNo", "sku"),
      };
    },
    estimateMicros: (n) => 200_000 + 4_500 * n,
  },
  menards: {
    actor: process.env.APIFY_MENARDS_ACTOR || "vant47~menards-scraper",
    input: (ids, s) => ({
      productIds: ids,
      ...(s.storeNumber ? { storeIds: [s.storeNumber] } : { locations: [s.zip] }),
      maxItems: ids.length,
      includeDetails: false,
    }),
    read: (r, wanted) => {
      if (r.recordType && r.recordType !== "PRODUCT") return null;
      const id = matchId(wanted, r.productId, r.url);
      if (!id) return null;
      return {
        productId: id, priceCents: cents(r.price), regularPriceCents: cents(r.regularPrice), inStock: bool(r.inStock), storeNumber: str(r.storeId),
        sku: sku(r, "sku", "skuNumber", "menardsSku", "itemNumber", "item_number"),
      };
    },
    estimateMicros: (n) => 50 + 4_000 * n,
  },
};
