"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { errorState, field } from "@/server/form";
import { createInvoice, deleteInvoice, emailInvoice, markInvoiceSent, resetInvoiceLink, saveInvoice, type InvoiceInput } from "@/server/invoices";

export async function newInvoiceAction(form: FormData) {
  const { ctx } = await requireContext();
  const estimateId = Number(field(form, "estimateId")) || null;
  const customerId = Number(field(form, "customerId")) || null;
  const id = await createInvoice(await getDb(), ctx, { estimateId, customerId });
  revalidatePath("/app/invoices");
  redirect(`/app/invoices/${id}`);
}

export async function deleteInvoiceAction(form: FormData) {
  const { ctx } = await requireContext();
  await deleteInvoice(await getDb(), ctx, Number(field(form, "id")));
  revalidatePath("/app/invoices");
  redirect("/app/invoices");
}

// Called by the invoice editor's autosave with the whole invoice.
export async function saveInvoiceAction(id: number, input: InvoiceInput): Promise<{ error?: string; customerId?: number | null }> {
  const { ctx } = await requireContext();
  try {
    const r = await saveInvoice(await getDb(), ctx, id, input);
    revalidatePath("/app/invoices");
    return { customerId: r.customerId };
  } catch (err) {
    return { error: errorState(err).error };
  }
}

export async function emailInvoiceAction(id: number, to: string, message: string): Promise<{ error?: string; ok?: string }> {
  const { ctx } = await requireContext();
  try {
    const sent = await emailInvoice(await getDb(), ctx, id, { to, message });
    if (!sent) return { error: "Email isn't set up on the site yet, so nothing was sent." };
    revalidatePath(`/app/invoices/${id}`);
    return { ok: `Sent to ${to.trim()}.` };
  } catch (err) {
    return { error: errorState(err).error };
  }
}

export async function markInvoiceSentAction(id: number): Promise<{ error?: string }> {
  const { ctx } = await requireContext();
  try {
    await markInvoiceSent(await getDb(), ctx, id);
    revalidatePath(`/app/invoices/${id}`);
    return {};
  } catch (err) {
    return { error: errorState(err).error };
  }
}

export async function resetInvoiceLinkAction(form: FormData) {
  const { ctx } = await requireContext();
  const id = Number(field(form, "id"));
  await resetInvoiceLink(await getDb(), ctx, id);
  revalidatePath(`/app/invoices/${id}`);
}
