import { and, asc, desc, eq, inArray, like, max, or, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import {
  companies, companySettings, customers, estimateLines, estimates, invoiceChanges, invoiceLines, invoices,
  CHANGE_KINDS, INVOICE_STATUSES, type ChangeKind, type InvoiceStatus,
} from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { NotFoundError, UserError } from "./errors";
import { getCompanyProfile } from "./company";
import { createCustomer, type CustomerInput } from "./customers";
import { checkCustomer, cleanLine, fixLineRefs, todayIso, type LineInput } from "./estimates";
import { newToken } from "./tokens";
import { appUrl, sendMail } from "./mail";
import { addDays, invoiceTotals } from "@/lib/invoice";
import { formatCents } from "@/lib/money";

// Invoices: project details, terms, the original work, and change orders or
// additions spelled out with their own lines. Every query is filtered by
// ctx.companyId, except getPublicInvoice, which is found by its secret link.

export type InvoiceLineInput = LineInput & { changePosition: number | null };

export type ChangeInput = { kind: string; title: string; description: string; changeDate: string; approvedBy: string };

export type InvoiceInput = {
  customerId: number | null;
  newCustomer?: CustomerInput | null;
  projectName: string;
  projectAddress: string;
  projectDetails: string;
  invoiceDate: string;
  dueDate: string;
  status: string;
  taxBp: number;
  laborRateCents: number | null;
  amountPaidCents: number;
  terms: string;
  notes: string;
  lines: InvoiceLineInput[];
  changes: ChangeInput[];
};

const MAX_LINES = 800;
const MAX_CHANGES = 50;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const isDup = (err: unknown) => String((err as { cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code).includes("ER_DUP_ENTRY");

async function nextNumberInsert(db: Db, ctx: TenantContext, values: Omit<typeof invoices.$inferInsert, "number" | "companyId" | "publicToken">): Promise<number> {
  for (let attempt = 0; ; attempt++) {
    const [{ top }] = await db.select({ top: max(invoices.number) }).from(invoices).where(eq(invoices.companyId, ctx.companyId));
    try {
      const [r] = await db
        .insert(invoices)
        .values({ ...values, companyId: ctx.companyId, number: Math.max(1000, top ?? 0) + 1, publicToken: newToken() })
        .$returningId();
      return r.id;
    } catch (err) {
      // Two people started an invoice at the same moment; take the next number.
      if (attempt < 3 && isDup(err)) continue;
      throw err;
    }
  }
}

// A new invoice, blank or copied from an estimate (its customer, job, rates and lines).
export async function createInvoice(db: Db, ctx: TenantContext, opts: { customerId?: number | null; estimateId?: number | null } = {}): Promise<number> {
  assertCan(ctx.role, "data.edit");
  const profile = await getCompanyProfile(db, ctx);
  const today = todayIso();
  const base = {
    invoiceDate: today,
    dueDate: addDays(today, profile.invoiceDueDays ?? 30),
    taxBp: profile.defaultTaxBp,
    laborRateCents: profile.defaultLaborRateCents,
    terms: profile.invoiceTerms ?? null,
    createdBy: ctx.userId,
  };
  if (opts.estimateId) {
    const [e] = await db.select().from(estimates).where(and(eq(estimates.id, opts.estimateId), eq(estimates.companyId, ctx.companyId)));
    if (!e) throw new NotFoundError("Estimate not found.");
    const lines = await db
      .select()
      .from(estimateLines)
      .where(and(eq(estimateLines.estimateId, e.id), eq(estimateLines.companyId, ctx.companyId)))
      .orderBy(asc(estimateLines.position));
    return db.transaction(async (tx) => {
      const id = await nextNumberInsert(tx as unknown as Db, ctx, {
        ...base, customerId: e.customerId, estimateId: e.id, projectName: e.jobName, projectAddress: e.jobAddress,
        taxBp: e.taxBp, laborRateCents: e.laborRateCents,
      });
      if (lines.length) {
        await tx.insert(invoiceLines).values(lines.map((l, position) => ({
          companyId: ctx.companyId, invoiceId: id, changePosition: null, position, kind: l.kind, itemId: l.itemId, assemblyId: l.assemblyId,
          description: l.description, unit: l.unit, qtyX1000: l.qtyX1000, materialCents: l.materialCents, costCents: l.costCents,
          laborCents: l.laborCents, laborHoursX10000: l.laborHoursX10000,
        })));
      }
      return id;
    });
  }
  const customerId = opts.customerId ?? null;
  if (customerId !== null) await checkCustomer(db, ctx, customerId);
  return nextNumberInsert(db, ctx, { ...base, customerId });
}

async function findInvoice(db: Db, ctx: TenantContext, id: number) {
  const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.companyId, ctx.companyId)));
  if (!inv) throw new NotFoundError("Invoice not found.");
  return inv;
}

async function loadParts(db: Db, companyId: number, inv: typeof invoices.$inferSelect) {
  const [lines, changes, customer] = await Promise.all([
    db.select().from(invoiceLines).where(and(eq(invoiceLines.invoiceId, inv.id), eq(invoiceLines.companyId, companyId))).orderBy(asc(invoiceLines.position)),
    db.select().from(invoiceChanges).where(and(eq(invoiceChanges.invoiceId, inv.id), eq(invoiceChanges.companyId, companyId))).orderBy(asc(invoiceChanges.position)),
    inv.customerId
      ? db.select().from(customers).where(and(eq(customers.id, inv.customerId), eq(customers.companyId, companyId))).then((r) => r[0] ?? null)
      : Promise.resolve(null),
  ]);
  const totals = invoiceTotals(lines, changes.length, inv.taxBp, inv.laborRateCents, inv.amountPaidCents);
  return { invoice: inv, lines, changes, customer, totals };
}

export async function getInvoice(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.view");
  return loadParts(db, ctx.companyId, await findInvoice(db, ctx, id));
}

// Saves the whole invoice: header, change orders and every line, replacing the old ones.
export async function saveInvoice(db: Db, ctx: TenantContext, id: number, input: InvoiceInput): Promise<{ customerId: number | null }> {
  assertCan(ctx.role, "data.edit");
  const current = await findInvoice(db, ctx, id);
  if (!(INVOICE_STATUSES as readonly string[]).includes(input.status)) throw new UserError("Pick a status.");
  if (!isDate(input.invoiceDate)) throw new UserError("Enter the invoice date.");
  if (input.dueDate && !isDate(input.dueDate)) throw new UserError("Enter a valid due date.");
  if (!Number.isInteger(input.taxBp) || input.taxBp < 0 || input.taxBp > 3000) throw new UserError("Sales tax must be between 0% and 30%.");
  if (input.laborRateCents !== null && (!Number.isInteger(input.laborRateCents) || input.laborRateCents < 0 || input.laborRateCents > 100000)) {
    throw new UserError("Labor rate must be between $0 and $1,000 an hour.");
  }
  if (!Number.isInteger(input.amountPaidCents) || input.amountPaidCents < 0 || input.amountPaidCents > 100_000_000) throw new UserError("Amount paid must be a dollar amount.");
  if (input.lines.length > MAX_LINES) throw new UserError(`An invoice can have up to ${MAX_LINES} lines.`);
  if (input.changes.length > MAX_CHANGES) throw new UserError(`An invoice can have up to ${MAX_CHANGES} change orders and additions.`);

  const changes = input.changes.map((c, i) => {
    if (!(CHANGE_KINDS as readonly string[]).includes(c.kind)) throw new UserError(`Change ${i + 1} has an unknown type.`);
    const title = c.title.trim().slice(0, 200);
    if (!title) throw new UserError(`Give change order ${i + 1} a title.`);
    if (c.changeDate && !isDate(c.changeDate)) throw new UserError(`Change order ${i + 1} has an invalid date.`);
    return {
      kind: c.kind as ChangeKind, title, description: c.description.trim().slice(0, 20000) || null,
      changeDate: c.changeDate || null, approvedBy: c.approvedBy.trim().slice(0, 200) || null,
    };
  });
  const lines = input.lines.map((l, i) => {
    const pos = l.changePosition;
    if (pos !== null && (!Number.isInteger(pos) || pos < 0 || pos >= changes.length)) throw new UserError(`Line ${i + 1} belongs to a change order that doesn't exist.`);
    return { ...cleanLine(l, i), changePosition: pos };
  });
  await fixLineRefs(db, ctx, lines);

  let customerId = input.customerId;
  if (input.newCustomer && input.newCustomer.name.trim()) customerId = await createCustomer(db, ctx, input.newCustomer);
  else if (customerId !== null) await checkCustomer(db, ctx, customerId);

  const status = input.status as InvoiceStatus;
  await db.transaction(async (tx) => {
    await tx
      .update(invoices)
      .set({
        customerId,
        projectName: input.projectName.trim().slice(0, 200) || null,
        projectAddress: input.projectAddress.trim().slice(0, 300) || null,
        projectDetails: input.projectDetails.trim().slice(0, 20000) || null,
        invoiceDate: input.invoiceDate,
        dueDate: input.dueDate || null,
        status,
        taxBp: input.taxBp,
        laborRateCents: input.laborRateCents,
        amountPaidCents: input.amountPaidCents,
        terms: input.terms.trim().slice(0, 20000) || null,
        notes: input.notes.trim().slice(0, 2000) || null,
        paidAt: status === "paid" ? current.paidAt ?? new Date() : null,
      })
      .where(and(eq(invoices.id, id), eq(invoices.companyId, ctx.companyId)));
    await tx.delete(invoiceLines).where(and(eq(invoiceLines.invoiceId, id), eq(invoiceLines.companyId, ctx.companyId)));
    await tx.delete(invoiceChanges).where(and(eq(invoiceChanges.invoiceId, id), eq(invoiceChanges.companyId, ctx.companyId)));
    if (changes.length) await tx.insert(invoiceChanges).values(changes.map((c, position) => ({ ...c, companyId: ctx.companyId, invoiceId: id, position })));
    if (lines.length) await tx.insert(invoiceLines).values(lines.map((l, position) => ({ ...l, companyId: ctx.companyId, invoiceId: id, position })));
  });
  return { customerId };
}

export async function deleteInvoice(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.edit");
  const res = await db.delete(invoices).where(and(eq(invoices.id, id), eq(invoices.companyId, ctx.companyId)));
  if (res[0].affectedRows === 0) throw new NotFoundError("Invoice not found.");
}

export async function listInvoices(db: Db, ctx: TenantContext, filter: { search?: string; status?: string; customerId?: number } = {}) {
  assertCan(ctx.role, "data.view");
  const conds: SQL[] = [eq(invoices.companyId, ctx.companyId)];
  const q = filter.search?.trim();
  if (q) {
    const n = Number(q);
    const pat = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
    const any = or(like(customers.name, pat), like(invoices.projectName, pat), like(invoices.projectAddress, pat), ...(Number.isInteger(n) ? [eq(invoices.number, n)] : []));
    if (any) conds.push(any);
  }
  if (filter.customerId) conds.push(eq(invoices.customerId, filter.customerId));
  if (filter.status && (INVOICE_STATUSES as readonly string[]).includes(filter.status)) conds.push(eq(invoices.status, filter.status as InvoiceStatus));
  const rows = await db
    .select({ inv: invoices, customerName: customers.name })
    .from(invoices)
    .leftJoin(customers, and(eq(customers.id, invoices.customerId), eq(customers.companyId, ctx.companyId)))
    .where(and(...conds))
    .orderBy(desc(invoices.number))
    .limit(300);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.inv.id);
  const [lineRows, changeRows] = await Promise.all([
    db.select().from(invoiceLines).where(and(eq(invoiceLines.companyId, ctx.companyId), inArray(invoiceLines.invoiceId, ids))),
    db.select({ invoiceId: invoiceChanges.invoiceId }).from(invoiceChanges).where(and(eq(invoiceChanges.companyId, ctx.companyId), inArray(invoiceChanges.invoiceId, ids))),
  ]);
  return rows.map(({ inv, customerName }) => {
    const lines = lineRows.filter((l) => l.invoiceId === inv.id).sort((a, b) => a.position - b.position);
    const t = invoiceTotals(lines, changeRows.filter((c) => c.invoiceId === inv.id).length, inv.taxBp, inv.laborRateCents, inv.amountPaidCents);
    return {
      id: inv.id, number: inv.number, customerName: customerName ?? null, projectName: inv.projectName, invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate, status: inv.status, total: t.total, balance: t.balance,
    };
  });
}

// ---------- Sharing with the customer ----------

export function invoiceLink(token: string) {
  return appUrl(`/i/${token}`);
}

// Makes a new customer link; the old one stops working.
export async function resetInvoiceLink(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.edit");
  await findInvoice(db, ctx, id);
  await db.update(invoices).set({ publicToken: newToken() }).where(and(eq(invoices.id, id), eq(invoices.companyId, ctx.companyId)));
}

// Notes that the invoice went to the customer (a draft becomes "sent").
export async function markInvoiceSent(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.edit");
  const inv = await findInvoice(db, ctx, id);
  await db
    .update(invoices)
    .set({ sentAt: new Date(), ...(inv.status === "draft" ? { status: "sent" as const } : {}) })
    .where(and(eq(invoices.id, id), eq(invoices.companyId, ctx.companyId)));
}

export function invoiceMessage(companyName: string, inv: { number: number; projectName: string | null }, balanceCents: number, dueDate: string | null, link: string) {
  const what = inv.projectName ? ` for ${inv.projectName}` : "";
  const due = dueDate ? `, due ${new Date(`${dueDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : "";
  return `${companyName} invoice #${inv.number}${what}: ${formatCents(balanceCents)}${due}. View it here: ${link}`;
}

// Emails the customer a link to the invoice. Returns false when site email isn't set up.
export async function emailInvoice(db: Db, ctx: TenantContext, id: number, input: { to: string; message: string }): Promise<boolean> {
  assertCan(ctx.role, "data.edit");
  const to = input.to.trim();
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to) || to.length > 254) throw new UserError("Enter one valid email address.");
  const { invoice, totals } = await getInvoice(db, ctx, id);
  const [company] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, ctx.companyId));
  const profile = await getCompanyProfile(db, ctx);
  const link = invoiceLink(invoice.publicToken);
  const note = input.message.trim().slice(0, 4000);
  const body = [
    note,
    note ? "" : null,
    invoiceMessage(company.name, invoice, totals.balance, invoice.dueDate, link),
    "",
    [company.name, profile.phone, profile.email].filter(Boolean).join("\n"),
  ].filter((x) => x !== null).join("\n");
  const sent = await sendMail(to, `Invoice #${invoice.number} from ${company.name}`, body, { replyTo: profile.email ?? undefined, fromName: company.name });
  if (sent) await markInvoiceSent(db, ctx, id);
  return sent;
}

// The customer's view, found only by the secret link. Never includes costs.
export async function getPublicInvoice(db: Db, token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [inv] = await db.select().from(invoices).where(eq(invoices.publicToken, token));
  if (!inv || inv.status === "void") return null;
  const parts = await loadParts(db, inv.companyId, inv);
  const [company] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, inv.companyId));
  const [s] = await db
    .select({ address: companySettings.address, phone: companySettings.phone, email: companySettings.email, logo: companySettings.logoDataUrl })
    .from(companySettings)
    .where(eq(companySettings.companyId, inv.companyId));
  return {
    ...parts,
    lines: parts.lines.map((l) => ({ ...l, costCents: null })),
    company: { name: company?.name ?? "", address: s?.address ?? null, phone: s?.phone ?? null, email: s?.email ?? null, logoDataUrl: s?.logo ?? null },
  };
}
