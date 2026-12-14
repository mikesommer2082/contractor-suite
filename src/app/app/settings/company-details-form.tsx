"use client";

import { useActionState } from "react";
import { saveCompanyProfileAction } from "../estimate-actions";
import { FormMessage, SubmitButton } from "@/components/forms";

export type CompanyDetails = { address: string; phone: string; email: string; tax: string; laborRate: string; terms: string; invoiceTerms: string; dueDays: string };

export function CompanyDetailsForm({ details }: { details: CompanyDetails }) {
  const [state, action] = useActionState(saveCompanyProfileAction, {});
  const v = (k: keyof CompanyDetails) => (state.error && state.values && k in state.values ? state.values[k] : details[k]);
  return (
    <form key={JSON.stringify(state.values ?? {})} action={action} className="card stack">
      <h2>Estimate and invoice details</h2>
      <p className="note" style={{ margin: 0 }}>Printed at the top of every estimate, and the starting values for new estimates.</p>
      <FormMessage state={state} />
      <div>
        <label htmlFor="address">Business address</label>
        <input id="address" name="address" defaultValue={v("address")} />
      </div>
      <div className="grid2">
        <div><label htmlFor="phone">Phone</label><input id="phone" name="phone" type="tel" defaultValue={v("phone")} /></div>
        <div><label htmlFor="cemail">Email</label><input id="cemail" name="email" type="email" defaultValue={v("email")} /></div>
        <div><label htmlFor="tax">Sales tax on materials (%)</label><input id="tax" name="tax" inputMode="decimal" placeholder="0" defaultValue={v("tax")} /></div>
        <div><label htmlFor="laborRate">Labor rate ($ per hour)</label><input id="laborRate" name="laborRate" inputMode="decimal" placeholder="e.g. 65.00" defaultValue={v("laborRate")} /></div>
      </div>
      <div>
        <label htmlFor="terms">Notes and terms for new estimates</label>
        <textarea id="terms" name="terms" rows={4} defaultValue={v("terms")} placeholder="e.g. Estimate valid for 30 days. 50% deposit to schedule."
          style={{ width: "100%", padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 8 }} />
      </div>
      <div className="grid2">
        <div>
          <label htmlFor="dueDays">Invoices are due after (days)</label>
          <input id="dueDays" name="dueDays" inputMode="numeric" placeholder="30" defaultValue={v("dueDays")} />
        </div>
      </div>
      <div>
        <label htmlFor="invoiceTerms">Terms for new invoices</label>
        <textarea id="invoiceTerms" name="invoiceTerms" rows={4} defaultValue={v("invoiceTerms")} placeholder="e.g. Payment due within 30 days. 1.5% monthly charge on late balances. Checks payable to …"
          style={{ width: "100%", padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 8 }} />
      </div>
      <SubmitButton pendingText="Saving…">Save</SubmitButton>
    </form>
  );
}
