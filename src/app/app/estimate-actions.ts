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
  };
  try {
    let tax: number | null, rate: number | null;
    try { tax = parsePercent(values.tax); } catch { throw new UserError("Sales tax must be a percentage like 7.25."); }
    try { rate = parseDollars(values.laborRate); } catch { throw new UserError("Labor rate must be a dollar amount."); }
    await saveCompanyProfile(await getDb(), ctx, {
      address: values.address, phone: values.phone, email: values.email,
      defaultTaxBp: tax ?? 0, defaultLaborRateCents: rate, estimateTerms: values.terms,
    });
  } catch (err) {
    return errorState(err, values);
  }
  revalidatePath("/app/settings");
  return { ok: "Saved." };
}
