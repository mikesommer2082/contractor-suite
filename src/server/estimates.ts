import { and, asc, desc, eq, inArray, like, max, or, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { assemblies, customers, estimateLines, estimates, items, ESTIMATE_STATUSES, LINE_KINDS, type EstimateStatus, type LineKind } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { NotFoundError, UserError } from "./errors";
import { getCompanyProfile } from "./company";
import { createCustomer, type CustomerInput } from "./customers";
import { estimateTotals } from "@/lib/estimate";

// Estimates and their lines. Every query is filtered by ctx.companyId.

export type LineInput = {
  kind: LineKind;
  itemId: number | null;
  assemblyId?: number | null;
  description: string;
  unit: string;
  qtyX1000: number;
  materialCents: number;
  costCents: number | null;
  laborCents: number;
  laborHoursX10000: number | null;
};

export type EstimateInput = {
  customerId: number | null;
  newCustomer?: CustomerInput | null;
  jobName: string;
  jobAddress: string;
  estimateDate: string;
  status: string;
  taxBp: number;
  laborRateCents: number | null;
  notes: string;
  lines: LineInput[];
};

const MAX_LINES = 500;
const BIG = 100_000_000; // $1,000,000 in cents; also 100,000 units in thousandths

export function todayIso(timeZone = "America/New_York") {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export async function createEstimate(db: Db, ctx: TenantContext, opts: { customerId?: number | null } = {}): Promise<number> {
  assertCan(ctx.role, "data.edit");
  const customerId = opts.customerId ?? null;
  if (customerId !== null) await checkCustomer(db, ctx, customerId);
  const profile = await getCompanyProfile(db, ctx);
  for (let attempt = 0; ; attempt++) {
    const [{ top }] = await db.select({ top: max(estimates.number) }).from(estimates).where(eq(estimates.companyId, ctx.companyId));
    try {
      const [r] = await db
        .insert(estimates)
        .values({
          companyId: ctx.companyId,
          number: Math.max(1000, top ?? 0) + 1,
          customerId,
          estimateDate: todayIso(),
          taxBp: profile.defaultTaxBp,
          laborRateCents: profile.defaultLaborRateCents,
          notes: profile.estimateTerms,
          createdBy: ctx.userId,
        })
        .$returningId();
      return r.id;
    } catch (err) {
      // Two people started an estimate at the same moment; take the next number.
      if (attempt < 3 && String((err as { cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code).includes("ER_DUP_ENTRY")) continue;
      throw err;
    }
  }
}

export async function checkCustomer(db: Db, ctx: TenantContext, customerId: number) {
  const [c] = await db.select({ id: customers.id }).from(customers).where(and(eq(customers.id, customerId), eq(customers.companyId, ctx.companyId)));
  if (!c) throw new UserError("Pick a customer from the list.");
}

async function findEstimate(db: Db, ctx: TenantContext, id: number) {
  const [e] = await db.select().from(estimates).where(and(eq(estimates.id, id), eq(estimates.companyId, ctx.companyId)));
  if (!e) throw new NotFoundError("Estimate not found.");
  return e;
}

export async function getEstimate(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.view");
  const estimate = await findEstimate(db, ctx, id);
  const lines = await db
    .select()
    .from(estimateLines)
    .where(and(eq(estimateLines.estimateId, id), eq(estimateLines.companyId, ctx.companyId)))
    .orderBy(asc(estimateLines.position));
  const customer = estimate.customerId
    ? (await db.select().from(customers).where(and(eq(customers.id, estimate.customerId), eq(customers.companyId, ctx.companyId))))[0] ?? null
    : null;
  return { estimate, lines, customer, totals: estimateTotals(lines, estimate.taxBp, estimate.laborRateCents) };
}

export function cleanLine(l: LineInput, i: number) {
  if (!(LINE_KINDS as readonly string[]).includes(l.kind)) throw new UserError(`Line ${i + 1} has an unknown type.`);
  const description = l.description.trim().slice(0, 300);
  if (!description) throw new UserError(`Line ${i + 1} needs a description.`);
  const ints = [l.qtyX1000, l.materialCents, l.laborCents, l.costCents ?? 0, l.laborHoursX10000 ?? 0];
  if (!ints.every((n) => Number.isInteger(n) && Math.abs(n) <= BIG)) throw new UserError(`Line ${i + 1} has a number that's too big.`);
  if (l.qtyX1000 < 0) throw new UserError(`Line ${i + 1}: quantity can't be negative. Use a negative price for a discount.`);
  if (l.kind === "section") {
    return { kind: l.kind, itemId: null, assemblyId: null, description, unit: null, qtyX1000: 0, materialCents: 0, costCents: null, laborCents: 0, laborHoursX10000: null };
  }
  return {
    kind: l.kind,
    itemId: l.kind === "item" ? l.itemId : null,
    assemblyId: l.kind === "assembly" ? l.assemblyId ?? null : null,
    description,
    unit: l.unit.trim().slice(0, 30) || null,
    qtyX1000: l.qtyX1000,
    materialCents: l.materialCents,
    costCents: l.costCents,
    laborCents: l.laborCents,
    laborHoursX10000: l.laborHoursX10000,
  };
}

// Item and assembly lines may only point at this company's items and assemblies;
// links to anything else are dropped (the line itself is kept).
export async function fixLineRefs(db: Db, ctx: TenantContext, lines: { itemId: number | null; assemblyId: number | null }[]) {
  // Item lines may only point at this company's items.
  const itemIds = [...new Set(lines.map((l) => l.itemId).filter((x): x is number => x !== null))];
  if (itemIds.length) {
    const found = await db.select({ id: items.id }).from(items).where(and(eq(items.companyId, ctx.companyId), inArray(items.id, itemIds)));
    const ok = new Set(found.map((f) => f.id));
    for (const l of lines) if (l.itemId !== null && !ok.has(l.itemId)) l.itemId = null;
  }
  // Same for assembly lines and this company's assemblies.
  const asmIds = [...new Set(lines.map((l) => l.assemblyId).filter((x): x is number => x != null))];
  if (asmIds.length) {
    const found = await db.select({ id: assemblies.id }).from(assemblies).where(and(eq(assemblies.companyId, ctx.companyId), inArray(assemblies.id, asmIds)));
    const ok = new Set(found.map((f) => f.id));
    for (const l of lines) if (l.assemblyId != null && !ok.has(l.assemblyId)) l.assemblyId = null;
  }
}

// Saves the whole estimate: header and every line, replacing the old lines.
export async function saveEstimate(db: Db, ctx: TenantContext, id: number, input: EstimateInput): Promise<{ customerId: number | null }> {
  assertCan(ctx.role, "data.edit");
  await findEstimate(db, ctx, id);
  if (!(ESTIMATE_STATUSES as readonly string[]).includes(input.status)) throw new UserError("Pick a status.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.estimateDate)) throw new UserError("Enter the estimate date.");
  if (!Number.isInteger(input.taxBp) || input.taxBp < 0 || input.taxBp > 3000) throw new UserError("Sales tax must be between 0% and 30%.");
  if (input.laborRateCents !== null && (!Number.isInteger(input.laborRateCents) || input.laborRateCents < 0 || input.laborRateCents > 100000)) {
    throw new UserError("Labor rate must be between $0 and $1,000 an hour.");
  }
  if (input.lines.length > MAX_LINES) throw new UserError(`An estimate can have up to ${MAX_LINES} lines.`);
  const lines = input.lines.map(cleanLine);

  await fixLineRefs(db, ctx, lines);

  let customerId = input.customerId;
  if (input.newCustomer && input.newCustomer.name.trim()) customerId = await createCustomer(db, ctx, input.newCustomer);
  else if (customerId !== null) await checkCustomer(db, ctx, customerId);

  await db.transaction(async (tx) => {
    await tx
      .update(estimates)
      .set({
        customerId,
        jobName: input.jobName.trim().slice(0, 200) || null,
        jobAddress: input.jobAddress.trim().slice(0, 300) || null,
        estimateDate: input.estimateDate,
        status: input.status as EstimateStatus,
        taxBp: input.taxBp,
        laborRateCents: input.laborRateCents,
        notes: input.notes.trim().slice(0, 2000) || null,
      })
      .where(and(eq(estimates.id, id), eq(estimates.companyId, ctx.companyId)));
    await tx.delete(estimateLines).where(and(eq(estimateLines.estimateId, id), eq(estimateLines.companyId, ctx.companyId)));
    if (lines.length) {
      await tx.insert(estimateLines).values(lines.map((l, position) => ({ ...l, companyId: ctx.companyId, estimateId: id, position })));
    }
  });
  return { customerId };
}

export async function deleteEstimate(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.edit");
  await findEstimate(db, ctx, id);
  await db.delete(estimates).where(and(eq(estimates.id, id), eq(estimates.companyId, ctx.companyId)));
}

export async function duplicateEstimate(db: Db, ctx: TenantContext, id: number): Promise<number> {
  assertCan(ctx.role, "data.edit");
  const { estimate, lines } = await getEstimate(db, ctx, id);
  const newId = await createEstimate(db, ctx, { customerId: estimate.customerId });
  await saveEstimate(db, ctx, newId, {
    customerId: estimate.customerId,
    jobName: estimate.jobName ?? "",
    jobAddress: estimate.jobAddress ?? "",
    estimateDate: todayIso(),
    status: "draft",
    taxBp: estimate.taxBp,
    laborRateCents: estimate.laborRateCents,
    notes: estimate.notes ?? "",
    lines: lines.map((l) => ({ ...l, unit: l.unit ?? "" })),
  });
  return newId;
}

export async function listEstimates(db: Db, ctx: TenantContext, filter: { search?: string; status?: string; customerId?: number } = {}) {
  assertCan(ctx.role, "data.view");
  const conds: SQL[] = [eq(estimates.companyId, ctx.companyId)];
  const q = filter.search?.trim();
  if (q) {
    const n = Number(q);
    const or_ = or(like(customers.name, `%${q}%`), like(estimates.jobName, `%${q}%`), like(estimates.jobAddress, `%${q}%`), ...(Number.isInteger(n) ? [eq(estimates.number, n)] : []));
    if (or_) conds.push(or_);
  }
  if (filter.customerId) conds.push(eq(estimates.customerId, filter.customerId));
  if (filter.status && (ESTIMATE_STATUSES as readonly string[]).includes(filter.status)) conds.push(eq(estimates.status, filter.status as EstimateStatus));
  const rows = await db
    .select({ e: estimates, customerName: customers.name })
    .from(estimates)
    .leftJoin(customers, and(eq(customers.id, estimates.customerId), eq(customers.companyId, ctx.companyId)))
    .where(and(...conds))
    .orderBy(desc(estimates.number))
    .limit(300);
  if (!rows.length) return [];
  const lineRows = await db
    .select()
    .from(estimateLines)
    .where(and(eq(estimateLines.companyId, ctx.companyId), inArray(estimateLines.estimateId, rows.map((r) => r.e.id))));
  return rows.map(({ e, customerName }) => {
    const lines = lineRows.filter((l) => l.estimateId === e.id).sort((a, b) => a.position - b.position);
    const t = estimateTotals(lines, e.taxBp, e.laborRateCents);
    return { id: e.id, number: e.number, customerName: customerName ?? null, jobName: e.jobName, estimateDate: e.estimateDate, status: e.status, total: t.total, lineCount: lines.length };
  });
}
