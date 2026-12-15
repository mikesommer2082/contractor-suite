import { and, desc, eq, gte, inArray, lt, ne, or, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { companySettings, itemStoreLinks, items, lookups, refreshJobs, refreshRuns, RETAILERS, type Retailer } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { NotFoundError, UserError } from "./errors";
import { ACTORS, FINISHED_BAD, FINISHED_OK, type ApifyApi, splitIntoRuns, isMemoryLimitError, SPLIT_RUN_MEMORY_MB } from "./apify";
import { enabledStores } from "./stores";
import { getBillingState, lookupLimitFor } from "./billing";
import { DEFAULT_MONTHLY_LOOKUP_LIMIT, PLAN } from "@/lib/plans";

// Price refresh: the Refresh button starts one Apify run per store and returns
// right away. Results are collected when Apify calls our webhook, when someone
// is watching the job page, or by the cron job, whichever comes first.

export type RefreshPlan = {
  byRetailer: { retailer: Retailer; count: number; estimateMicros: number }[];
  lookupCount: number;
  estimateMicros: number;
  skippedNoStore: number;
  monthUsed: number;
  monthLimit: number;
};

function monthStart(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function lookupsThisMonth(db: Db, companyId: number) {
  const [r] = await db
    .select({ n: sql<number>`count(*)` })
    .from(lookups)
    .where(and(eq(lookups.companyId, companyId), gte(lookups.createdAt, monthStart()), ne(lookups.status, "failed")));
  return Number(r?.n ?? 0);
}

async function linksToRefresh(db: Db, ctx: TenantContext, itemIds: number[] | "all") {
  const where = [eq(itemStoreLinks.companyId, ctx.companyId)];
  if (itemIds !== "all") {
    if (!itemIds.length) return [];
    where.push(inArray(itemStoreLinks.itemId, itemIds));
  }
  return db
    .select({ itemId: itemStoreLinks.itemId, retailer: itemStoreLinks.retailer, productId: itemStoreLinks.productId })
    .from(itemStoreLinks)
    .innerJoin(items, and(eq(items.id, itemStoreLinks.itemId), eq(items.companyId, ctx.companyId)))
    .where(and(...where));
}

export async function planRefresh(db: Db, ctx: TenantContext, itemIds: number[] | "all"): Promise<RefreshPlan> {
  assertCan(ctx, "data.view");
  const links = (await linksToRefresh(db, ctx, itemIds)).filter((l) => l.productId);
  const { stores } = await enabledStores(db, ctx);
  const on = new Set(stores.map((s) => s.retailer));
  const byRetailer = RETAILERS.filter((r) => on.has(r))
    .map((retailer) => {
      const mine = links.filter((l) => l.retailer === retailer);
      const runs = splitIntoRuns([...new Set(mine.map((l) => l.productId!))], ACTORS[retailer]);
      return { retailer, count: mine.length, estimateMicros: runs.reduce((a, ids) => a + ACTORS[retailer].estimateMicros(ids.length), 0) };
    })
    .filter((r) => r.count > 0);
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.companyId, ctx.companyId));
  return {
    byRetailer,
    lookupCount: byRetailer.reduce((a, r) => a + r.count, 0),
    estimateMicros: byRetailer.reduce((a, r) => a + r.estimateMicros, 0),
    skippedNoStore: links.filter((l) => !on.has(l.retailer)).length,
    monthUsed: await lookupsThisMonth(db, ctx.companyId),
    // Trial accounts get a smaller allowance.
    monthLimit: lookupLimitFor(await getBillingState(db, ctx.companyId), settings?.monthlyLookupLimit ?? DEFAULT_MONTHLY_LOOKUP_LIMIT),
  };
}

export async function startRefresh(db: Db, ctx: TenantContext, apify: ApifyApi, itemIds: number[] | "all", webhookUrl?: string): Promise<number> {
  assertCan(ctx, "data.edit");
  const plan = await planRefresh(db, ctx, itemIds);
  if (plan.lookupCount === 0) {
    throw new UserError(plan.skippedNoStore ? "None of these items have links to a store you've turned on. Check Stores." : "None of these items have store links yet. Add a product link on the item first.");
  }
  if (plan.monthUsed + plan.lookupCount > plan.monthLimit) {
    const left = Math.max(0, plan.monthLimit - plan.monthUsed);
    const where = (await getBillingState(db, ctx.companyId)).onTrial && plan.monthLimit === PLAN.trialLookups
      ? `The free trial includes ${PLAN.trialLookups} lookups; subscribe under Billing for more.`
      : "An owner can raise the limit in Stores.";
    throw new UserError(`This refresh needs ${plan.lookupCount} lookups, but only ${left} are left of your ${plan.monthLimit} monthly limit. ${where}`);
  }
  const { stores, zip } = await enabledStores(db, ctx);
  const links = (await linksToRefresh(db, ctx, itemIds)).filter((l) => l.productId);

  const jobId = await db.transaction(async (tx) => {
    const [job] = await tx.insert(refreshJobs).values({ companyId: ctx.companyId, userId: ctx.userId, lookupCount: plan.lookupCount }).$returningId();
    return job.id;
  });

  for (const { retailer } of plan.byRetailer) {
    const store = stores.find((s) => s.retailer === retailer)!;
    const spec = ACTORS[retailer];
    const all = links.filter((l) => l.retailer === retailer);
    // Several smaller runs per store read prices at the same time.
    for (const ids of splitIntoRuns([...new Set(all.map((l) => l.productId!))], spec)) {
      const wanted = new Set(ids);
      const mine = all.filter((l) => wanted.has(l.productId!));
      const [run] = await db.insert(refreshRuns).values({ companyId: ctx.companyId, jobId, retailer }).$returningId();
      await db.insert(lookups).values(
        mine.map((l) => ({
          companyId: ctx.companyId,
          userId: ctx.userId,
          jobId,
          runId: run.id,
          itemId: l.itemId,
          retailer,
          productId: l.productId!,
          storeNumber: store.storeNumber,
        })),
      );
      await launchRun(db, apify, run.id, retailer, ids, { storeNumber: store.storeNumber, zip }, webhookUrl);
    }
  }
  await finishJobIfDone(db, jobId);
  return jobId;
}

// Starts one Apify run. If Apify is busy with other runs, the run waits ("starting",
// with lastCheckedAt set) and startWaitingRuns tries again shortly.
async function launchRun(
  db: Db, apify: ApifyApi, runId: number, retailer: Retailer, ids: string[],
  store: { storeNumber: string | null; zip: string | null }, webhookUrl?: string,
) {
  const spec = ACTORS[retailer];
  const opts = { webhookUrl, maxTotalChargeUsd: (spec.estimateMicros(ids.length) * 2) / 1_000_000 + 0.05 };
  const split = spec.batchSize < 10_000;
  try {
    let started;
    try {
      started = await apify.startRun(spec.actor, spec.input(ids, store), split ? { ...opts, memoryMbytes: SPLIT_RUN_MEMORY_MB } : opts);
    } catch (err) {
      // Some readers need more memory than we asked for: try again with their default.
      if (!split || isMemoryLimitError(err)) throw err;
      started = await apify.startRun(spec.actor, spec.input(ids, store), opts);
    }
    await db.update(refreshRuns).set({ apifyRunId: started.id, datasetId: started.defaultDatasetId, status: "running", lastCheckedAt: null }).where(eq(refreshRuns.id, runId));
  } catch (err) {
    if (isMemoryLimitError(err)) {
      await db.update(refreshRuns).set({ status: "starting", lastCheckedAt: new Date() }).where(eq(refreshRuns.id, runId));
      return;
    }
    await failRun(db, runId, `Couldn't start the price reader: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// Tries again to start runs that were waiting for Apify to have room.
export async function startWaitingRuns(db: Db, apify: ApifyApi, jobId?: number) {
  const before = new Date(Date.now() - 5_000);
  const where = [eq(refreshRuns.status, "starting"), isNull(refreshRuns.apifyRunId), lt(refreshRuns.lastCheckedAt, before)];
  if (jobId !== undefined) where.push(eq(refreshRuns.jobId, jobId));
  const waiting = await db.select().from(refreshRuns).where(and(...where)).limit(10);
  for (const run of waiting) {
    // Claim it, so two checks at once don't both start it.
    const claim = await db.update(refreshRuns).set({ lastCheckedAt: new Date() }).where(and(eq(refreshRuns.id, run.id), eq(refreshRuns.status, "starting"), eq(refreshRuns.lastCheckedAt, run.lastCheckedAt!)));
    if (claim[0].affectedRows === 0) continue;
    const pending = await db.select().from(lookups).where(and(eq(lookups.runId, run.id), eq(lookups.status, "queued")));
    if (!pending.length) {
      await failRun(db, run.id, "Nothing left to check");
      await finishJobIfDone(db, run.jobId);
      continue;
    }
    const [settings] = await db.select({ zip: companySettings.zip }).from(companySettings).where(eq(companySettings.companyId, run.companyId));
    const ids = [...new Set(pending.map((l) => l.productId))];
    await launchRun(db, apify, run.id, run.retailer, ids, { storeNumber: pending[0].storeNumber, zip: settings?.zip ?? null });
    await finishJobIfDone(db, run.jobId);
  }
}

async function failRun(db: Db, runId: number, error: string) {
  await db.update(refreshRuns).set({ status: "failed", error: error.slice(0, 500), finishedAt: new Date() }).where(eq(refreshRuns.id, runId));
  await db.update(lookups).set({ status: "failed", error: "Store reader failed", completedAt: new Date() }).where(and(eq(lookups.runId, runId), eq(lookups.status, "queued")));
}

async function finishJobIfDone(db: Db, jobId: number) {
  const runs = await db.select({ status: refreshRuns.status }).from(refreshRuns).where(eq(refreshRuns.jobId, jobId));
  if (runs.some((r) => r.status === "starting" || r.status === "running")) return;
  const status = runs.length && runs.every((r) => r.status === "failed") ? "failed" : "done";
  await db.update(refreshJobs).set({ status, finishedAt: new Date() }).where(and(eq(refreshJobs.id, jobId), eq(refreshJobs.status, "running")));
}

// Checks one run with Apify and, once it has finished, saves its prices.
// Safe to call from several places at once: only one caller claims the results.
export async function collectRun(db: Db, apify: ApifyApi, runRowId: number): Promise<"pending" | "collected" | "failed" | "skipped"> {
  const [run] = await db.select().from(refreshRuns).where(eq(refreshRuns.id, runRowId));
  if (!run || run.status !== "running" || !run.apifyRunId) return "skipped";
  await db.update(refreshRuns).set({ lastCheckedAt: new Date() }).where(eq(refreshRuns.id, run.id));
  const info = await apify.getRun(run.apifyRunId);
  if (info.status !== FINISHED_OK && !FINISHED_BAD.includes(info.status)) return "pending";

  // Claim the run so no other caller processes it.
  const claim = await db
    .update(refreshRuns)
    .set({ status: info.status === FINISHED_OK ? "collected" : "failed", finishedAt: new Date(), costMicros: info.usageTotalUsd != null ? Math.round(info.usageTotalUsd * 1_000_000) : null })
    .where(and(eq(refreshRuns.id, run.id), eq(refreshRuns.status, "running")));
  if (claim[0].affectedRows !== 1) return "skipped";

  if (info.status !== FINISHED_OK) {
    await failRun(db, run.id, `Store reader ended with status ${info.status}`);
    await finishJobIfDone(db, run.jobId);
    return "failed";
  }

  try {
    const rows = await apify.getItems(info.defaultDatasetId || run.datasetId!);
    const pending = await db.select().from(lookups).where(and(eq(lookups.runId, run.id), eq(lookups.status, "queued")));
    const wanted = new Set(pending.map((l) => l.productId));
    const found = new Map<string, ReturnType<(typeof ACTORS)[Retailer]["read"]>>();
    for (const row of rows) {
      const r = ACTORS[run.retailer].read(row, wanted);
      if (r && r.priceCents !== null && !found.has(r.productId)) found.set(r.productId, r);
    }
    const now = new Date();
    for (const l of pending) {
      const r = found.get(l.productId);
      if (r) {
        await db.update(lookups).set({ status: "ok", priceCents: r.priceCents, completedAt: now }).where(eq(lookups.id, l.id));
        if (l.itemId) {
          await db
            .update(itemStoreLinks)
            .set({
              priceCents: r.priceCents, regularPriceCents: r.regularPriceCents, inStock: r.inStock, storeNumber: r.storeNumber ?? l.storeNumber, pricedAt: now, lastError: null,
              // The store's item number, when the price service sends one.
              ...(r.sku ? { sku: r.sku } : {}),
            })
            .where(and(eq(itemStoreLinks.itemId, l.itemId), eq(itemStoreLinks.retailer, run.retailer), eq(itemStoreLinks.companyId, run.companyId), eq(itemStoreLinks.productId, l.productId)));
          // Brand and model fill in only where the item has none, so typed values are kept.
          if (r.manufacturer) {
            await db.update(items).set({ manufacturer: r.manufacturer }).where(and(eq(items.id, l.itemId), eq(items.companyId, run.companyId), isNull(items.manufacturer)));
          }
          if (r.modelNumber) {
            await db.update(items).set({ modelNumber: r.modelNumber }).where(and(eq(items.id, l.itemId), eq(items.companyId, run.companyId), isNull(items.modelNumber)));
          }
        }
      } else {
        await db.update(lookups).set({ status: "failed", error: "No price found at this store", completedAt: now }).where(eq(lookups.id, l.id));
        if (l.itemId) {
          await db
            .update(itemStoreLinks)
            .set({ lastError: "No price found at your store on the last refresh" })
            .where(and(eq(itemStoreLinks.itemId, l.itemId), eq(itemStoreLinks.retailer, run.retailer), eq(itemStoreLinks.companyId, run.companyId)));
        }
      }
    }
  } catch (err) {
    // Put the run back so the next check tries again.
    await db.update(refreshRuns).set({ status: "running", finishedAt: null, error: String(err).slice(0, 500) }).where(eq(refreshRuns.id, run.id));
    throw err;
  }
  await finishJobIfDone(db, run.jobId);
  return "collected";
}

// Used by the cron job: check runs that haven't been checked for a while.
// Runs that never started or have been going for over 2 hours are failed.
export async function collectStaleRuns(db: Db, apify: ApifyApi, olderThanMs = 60_000) {
  const cutoff = new Date(Date.now() - olderThanMs);
  const stuckStart = new Date(Date.now() - 10 * 60_000);
  const tooOld = new Date(Date.now() - 2 * 3600_000);
  await startWaitingRuns(db, apify);
  const starting = await db.select().from(refreshRuns).where(and(eq(refreshRuns.status, "starting"), lt(refreshRuns.startedAt, stuckStart)));
  for (const r of starting) {
    await failRun(db, r.id, "The price reader never started");
    await finishJobIfDone(db, r.jobId);
  }
  const running = await db
    .select()
    .from(refreshRuns)
    .where(and(eq(refreshRuns.status, "running"), or(isNull(refreshRuns.lastCheckedAt), lt(refreshRuns.lastCheckedAt, cutoff))))
    .limit(20);
  const results: Record<string, number> = {};
  for (const r of running) {
    let outcome: string;
    try {
      outcome = await collectRun(db, apify, r.id);
      if (outcome === "pending" && r.startedAt < tooOld) {
        await failRun(db, r.id, "The price reader took too long");
        await finishJobIfDone(db, r.jobId);
        outcome = "failed";
      }
    } catch (err) {
      console.error("[refresh] collect failed", r.id, err);
      outcome = "error";
    }
    results[outcome] = (results[outcome] ?? 0) + 1;
  }
  return results;
}

export async function collectByApifyRunId(db: Db, apify: ApifyApi, apifyRunId: string) {
  const [run] = await db.select({ id: refreshRuns.id }).from(refreshRuns).where(eq(refreshRuns.apifyRunId, apifyRunId));
  if (!run) return "unknown";
  return collectRun(db, apify, run.id);
}

export type JobView = {
  id: number;
  status: "running" | "done" | "failed";
  createdAt: Date;
  finishedAt: Date | null;
  lookupCount: number;
  ok: number;
  failed: number;
  queued: number;
  runs: { retailer: Retailer; status: string; error: string | null }[];
};

// A job's progress; while it runs, nudges collection of runs not checked recently.
export async function getJob(db: Db, ctx: TenantContext, jobId: number, apify?: ApifyApi): Promise<JobView> {
  assertCan(ctx, "data.view");
  const [job] = await db.select().from(refreshJobs).where(and(eq(refreshJobs.id, jobId), eq(refreshJobs.companyId, ctx.companyId)));
  if (!job) throw new NotFoundError("Refresh not found.");
  if (job.status === "running" && apify) {
    await startWaitingRuns(db, apify, job.id);
    const cutoff = new Date(Date.now() - 2_500);
    const runs = await db
      .select()
      .from(refreshRuns)
      .where(and(eq(refreshRuns.jobId, job.id), eq(refreshRuns.status, "running"), or(isNull(refreshRuns.lastCheckedAt), lt(refreshRuns.lastCheckedAt, cutoff))));
    await Promise.all(
      runs.map((r) =>
        collectRun(db, apify, r.id).catch((err) => console.error("[refresh] collect failed", r.id, err)),
      ),
    );
  }
  const [fresh] = await db.select().from(refreshJobs).where(eq(refreshJobs.id, job.id));
  const counts = await db
    .select({ status: lookups.status, n: sql<number>`count(*)` })
    .from(lookups)
    .where(and(eq(lookups.jobId, job.id), eq(lookups.companyId, ctx.companyId)))
    .groupBy(lookups.status);
  const n = (s: string) => Number(counts.find((c) => c.status === s)?.n ?? 0);
  const runs = await db.select({ retailer: refreshRuns.retailer, status: refreshRuns.status, error: refreshRuns.error }).from(refreshRuns).where(eq(refreshRuns.jobId, job.id));
  return { id: fresh.id, status: fresh.status, createdAt: fresh.createdAt, finishedAt: fresh.finishedAt, lookupCount: fresh.lookupCount, ok: n("ok"), failed: n("failed"), queued: n("queued"), runs };
}

export async function recentJobs(db: Db, ctx: TenantContext, limit = 10) {
  assertCan(ctx, "data.view");
  return db.select().from(refreshJobs).where(eq(refreshJobs.companyId, ctx.companyId)).orderBy(desc(refreshJobs.createdAt)).limit(limit);
}
