"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { errorState, field, type FormState } from "@/server/form";
import { createCustomer, deleteCustomer, updateCustomer, type CustomerInput } from "@/server/customers";
import { createEstimate, deleteEstimate, duplicateEstimate, saveEstimate, type EstimateInput } from "@/server/estimates";
import { saveCompanyProfile } from "@/server/company";
import { parseDollars, parsePercent } from "@/lib/money";
import { UserError } from "@/server/errors";
import { createItem, getItem } from "@/server/items";
import { parseHours } from "@/lib/money";

function customerInput(form: FormData): CustomerInput {
  return {
    name: field(form, "name"), phone: field(form, "phone"), cellPhone: field(form, "cellPhone"),
    email: field(form, "email"), address: field(form, "address"), notes: field(form, "notes"),
  };
}

export async function saveCustomerAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  const id = Number(field(form, "id")) || null;
  const values = customerInput(form);
  let newId: number | null = null;
  try {
    if (id) await updateCustomer(await getDb(), ctx, id, values);
    else newId = await createCustomer(await getDb(), ctx, values);
  } catch (err) {
    return errorState(err, values as unknown as Record<string, string>);
  }
  revalidatePath("/app/customers");
  if (newId) redirect(`/app/customers/${newId}`);
  return { ok: "Saved." };
}

export async function deleteCustomerAction(form: FormData) {
  const { ctx } = await requireContext();
  await deleteCustomer(await getDb(), ctx, Number(field(form, "id")));
  revalidatePath("/app/customers");
  redirect("/app/customers");
}

export async function newEstimateAction(form: FormData) {
  const { ctx } = await requireContext();
  const customerId = Number(field(form, "customerId")) || null;
  const id = await createEstimate(await getDb(), ctx, { customerId });
  redirect(`/app/estimates/${id}`);
}

export async function duplicateEstimateAction(form: FormData) {
  const { ctx } = await requireContext();
  const id = await duplicateEstimate(await getDb(), ctx, Number(field(form, "id")));
  revalidatePath("/app/estimates");
  redirect(`/app/estimates/${id}`);
}

export async function deleteEstimateAction(form: FormData) {
  const { ctx } = await requireContext();
  await deleteEstimate(await getDb(), ctx, Number(field(form, "id")));
  revalidatePath("/app/estimates");
  redirect("/app/estimates");
}

// Called by the estimate editor's autosave with the whole estimate.
export async function saveEstimateAction(id: number, input: EstimateInput): Promise<{ error?: string; customerId?: number | null }> {
  const { ctx } = await requireContext();
  try {
    const r = await saveEstimate(await getDb(), ctx, id, input);
    revalidatePath("/app/estimates");
    return { customerId: r.customerId };
  } catch (err) {
    const s = errorState(err);
    return { error: s.error };
  }
}

export async function saveCompanyProfileAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  const values = {
    address: field(form, "address"), phone: field(form, "phone"), email: field(form, "email"),
    tax: field(form, "tax"), laborRate: field(form, "laborRate"), terms: field(form, "terms"),
    invoiceTerms: field(form, "invoiceTerms"), dueDays: field(form, "dueDays"),
  };
  try {
    let tax: number | null, rate: number | null;
    try { tax = parsePercent(values.tax); } catch { throw new UserError("Sales tax must be a percentage like 7.25."); }
    try { rate = parseDollars(values.laborRate); } catch { throw new UserError("Labor rate must be a dollar amount."); }
    await saveCompanyProfile(await getDb(), ctx, {
      address: values.address, phone: values.phone, email: values.email,
      defaultTaxBp: tax ?? 0, defaultLaborRateCents: rate, estimateTerms: values.terms,
      invoiceTerms: values.invoiceTerms,
      invoiceDueDays: values.dueDays.trim() === "" ? 30 : /^\d+$/.test(values.dueDays.trim()) ? Number(values.dueDays.trim()) : -1,
    });
  } catch (err) {
    return errorState(err, values);
  }
  revalidatePath("/app/settings");
  return { ok: "Saved." };
}

export type NewItemFields = { name: string; unit: string; categoryId: string; cost: string; labor: string; laborType: string; link: string };
export type NewItemResult = {
  error?: string;
  item?: { id: number; name: string; unit: string; categoryName: string | null; sellCents: number | null; costCents: number | null; laborCents: number; laborHoursX10000: number | null };
};

// Adds an item to the pricing database from inside an estimate and returns it priced.
export async function createItemFromEstimateAction(f: NewItemFields): Promise<NewItemResult> {
  const { ctx } = await requireContext();
  try {
    let cost: number | null, labor: number | null = null, hours: number | null = null;
    try { cost = parseDollars(f.cost); } catch { throw new UserError("Cost must be a dollar amount."); }
    if (f.laborType === "hours") {
      try { hours = parseHours(f.labor); } catch { throw new UserError("Labor hours must be a number like 0.25 (up to 4 decimal places)."); }
    } else {
      try { labor = parseDollars(f.labor); } catch { throw new UserError("Labor must be a dollar amount."); }
    }
    const link = f.link.trim();
    if (cost === null && !link) throw new UserError("Enter your cost, or paste a store link so the price can be looked up.");
    const { retailerFromUrl } = await import("@/lib/retailers");
    const retailer = link ? retailerFromUrl(link) : null;
    if (link && !retailer) throw new UserError("The link must be a Home Depot, Lowe's or Menards product page.");
    const db = await getDb();
    const id = await createItem(db, ctx, {
      name: f.name, unit: f.unit, categoryId: Number(f.categoryId) || null, markupBpOverride: null,
      laborCents: labor ?? 0, laborHoursX10000: hours, costSource: cost !== null ? "manual" : "lowest", manualCostCents: cost,
      notes: "", links: retailer ? { [retailer]: link } : {},
    });
    const it = await getItem(db, ctx, id);
    revalidatePath("/app/items");
    return {
      item: {
        id: it.id, name: it.name, unit: it.unit, categoryName: it.categoryName, sellCents: it.priced.sellCents,
        costCents: it.priced.costCents, laborCents: it.priced.laborCents, laborHoursX10000: it.priced.laborHoursX10000,
      },
    };
  } catch (err) {
    return { error: errorState(err).error };
  }
}

export async function importCustomersAction(_: unknown, form: FormData): Promise<FormState & { errors?: string[] }> {
  const { ctx } = await requireContext();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file to import." };
  if (file.size > 2_000_000) return { error: "That file is too big. Split it into files under 2 MB." };
  try {
    const { importCustomersCsv, importCustomerRows } = await import("@/server/customers");
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".xls")) throw new UserError("That's an older Excel (.xls) file. Open it in Excel and use Save As → Excel Workbook (.xlsx) or CSV, then upload that.");
    let r;
    if (lower.endsWith(".xlsx")) {
      const { readSheet } = await import("read-excel-file/node");
      let data;
      try { data = await readSheet(Buffer.from(await file.arrayBuffer())); } catch { throw new UserError("Couldn't read that Excel file. Try saving it as CSV and uploading that."); }
      const rows = data.map((row) => row.map((c) => (c === null || c === undefined ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c))));
      r = await importCustomerRows(await getDb(), ctx, rows);
    } else {
      r = await importCustomersCsv(await getDb(), ctx, await file.text());
    }
    revalidatePath("/app/customers");
    return { ok: `Added ${r.created}, filled in details for ${r.updated}, skipped ${r.skipped} already up to date or blank.`, errors: r.errors };
  } catch (err) {
    return errorState(err);
  }
}
