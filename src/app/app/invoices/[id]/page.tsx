import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { estimates, companies } from "@/db/schema";
import { requireContext } from "@/server/session";
import { getInvoice, invoiceLink } from "@/server/invoices";
import { listCustomers } from "@/server/customers";
import { listItems } from "@/server/items";
import { listCategories } from "@/server/categories";
import { listAssemblies } from "@/server/assemblies";
import { can } from "@/server/permissions";
import { NotFoundError } from "@/server/errors";
import { InvoiceEditor } from "./invoice-editor";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireContext();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const db = await getDb();
  let data;
  try {
    data = await getInvoice(db, ctx, id);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const [custs, items, cats, company] = await Promise.all([
    listCustomers(db, ctx), listItems(db, ctx), listCategories(db, ctx),
    db.select({ name: companies.name }).from(companies).where(eq(companies.id, ctx.companyId)).then((r) => r[0]),
  ]);
  const asms = await listAssemblies(db, ctx, { itemList: items });
  const { invoice, lines, changes } = data;
  const [est] = invoice.estimateId
    ? await db.select({ number: estimates.number }).from(estimates).where(and(eq(estimates.id, invoice.estimateId), eq(estimates.companyId, ctx.companyId)))
    : [];
  return (
    <InvoiceEditor
      key={invoice.id}
      canEdit={can(ctx.role, "data.edit")}
      invoice={{
        id: invoice.id, number: invoice.number, customerId: invoice.customerId, projectName: invoice.projectName ?? "", projectAddress: invoice.projectAddress ?? "",
        projectDetails: invoice.projectDetails ?? "", invoiceDate: invoice.invoiceDate, dueDate: invoice.dueDate ?? "", status: invoice.status,
        taxBp: invoice.taxBp, laborRateCents: invoice.laborRateCents, amountPaidCents: invoice.amountPaidCents, terms: invoice.terms ?? "", notes: invoice.notes ?? "",
        estimateId: invoice.estimateId, estimateNumber: est?.number ?? null, sentAt: invoice.sentAt ? invoice.sentAt.toISOString() : null,
        link: invoiceLink(invoice.publicToken), companyName: company?.name ?? "",
        lines: lines.map((l) => ({
          kind: l.kind, itemId: l.itemId, assemblyId: l.assemblyId, description: l.description, unit: l.unit ?? "", qtyX1000: l.qtyX1000,
          materialCents: l.materialCents, costCents: l.costCents, laborCents: l.laborCents, laborHoursX10000: l.laborHoursX10000, changePosition: l.changePosition,
        })),
        changes: changes.map((c) => ({ kind: c.kind, title: c.title, description: c.description ?? "", changeDate: c.changeDate ?? "", approvedBy: c.approvedBy ?? "" })),
      }}
      customers={custs.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? "", cell: c.cellPhone ?? "", email: c.email ?? "", address: c.address ?? "" }))}
      items={items.map((i) => ({
        id: i.id, name: i.name, unit: i.unit, categoryName: i.categoryName, skus: i.links.map((l) => l.sku).filter(Boolean).join(" "), manufacturer: i.manufacturer, modelNumber: i.modelNumber,
        sellCents: i.priced.sellCents, costCents: i.priced.costCents, laborCents: i.priced.laborCents, laborHoursX10000: i.priced.laborHoursX10000,
      }))}
      assemblies={asms.map((a) => ({
        id: a.id, name: a.name, unit: a.unit,
        materialCents: a.price.materialCents, costCents: a.price.costCents, laborCents: a.price.laborCents, laborHoursX10000: a.price.laborHoursX10000,
        components: a.components.map((c) => ({ itemId: c.itemId, qtyX1000: c.qtyX1000 })),
        extraLaborCents: a.laborCents, extraLaborHoursX10000: a.laborHoursX10000,
      }))}
      categories={cats.map((c) => ({ id: c.id, name: c.label, markupBp: c.markupBp }))}
    />
  );
}
