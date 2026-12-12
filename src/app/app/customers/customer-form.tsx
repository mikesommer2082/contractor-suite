"use client";

import Link from "next/link";
import { useActionState } from "react";
import { saveCustomerAction } from "../estimate-actions";
import { FormMessage, SubmitButton } from "@/components/forms";

export type CustomerFormData = { id: number | null; name: string; phone: string; cellPhone: string; email: string; address: string; notes: string };

export function CustomerForm({ customer, canEdit }: { customer: CustomerFormData; canEdit: boolean }) {
  const [state, action] = useActionState(saveCustomerAction, {});
  const v = (k: keyof CustomerFormData) => (state.error && state.values && k in state.values ? state.values[k] : String(customer[k] ?? ""));
  const input = (k: keyof CustomerFormData, label: string, type = "text") => (
    <div>
      <label htmlFor={k}>{label}</label>
      <input id={k} name={k} type={type} defaultValue={v(k)} disabled={!canEdit} required={k === "name"} />
    </div>
  );
  return (
    <form key={JSON.stringify(state.values ?? {})} action={action} className="card stack">
      <input type="hidden" name="id" value={customer.id ?? ""} />
      <FormMessage state={state} />
      <div className="grid2">
        {input("name", "Name")}
        {input("email", "Email", "email")}
        {input("phone", "Phone", "tel")}
        {input("cellPhone", "Cell phone", "tel")}
      </div>
      {input("address", "Address")}
      {input("notes", "Notes")}
      {canEdit ? (
        <div className="row">
          <SubmitButton pendingText="Saving…">{customer.id ? "Save changes" : "Add customer"}</SubmitButton>
          <Link className="btn secondary" href="/app/customers">Back to customers</Link>
        </div>
      ) : null}
    </form>
  );
}
