"use client";

import { useActionState } from "react";
import { saveStoresAction } from "../pricing-actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { RETAILER_LABEL, STORE_FINDER } from "@/lib/retailers";
import type { StoreChoice } from "@/server/stores";

export function StoresForm({ stores, zip, limit, used, canEdit, canSetLimit }: { stores: StoreChoice[]; zip: string; limit: number; used: number; canEdit: boolean; canSetLimit: boolean }) {
  const [state, action] = useActionState(saveStoresAction, {});
  return (
    <form action={action} className="stack">
      <div className="card stack">
        <h2>Your stores</h2>
        <p className="note" style={{ marginTop: 0 }}>
          Prices are read from the store you pick for each retailer. Find a store&apos;s number with the store finder link; it&apos;s on the store&apos;s page.
          If you leave a number blank, the store nearest your ZIP code is used.
        </p>
        <FormMessage state={state} />
        <div style={{ maxWidth: 200 }}>
          <label htmlFor="zip">ZIP code</label>
          <input id="zip" name="zip" inputMode="numeric" maxLength={5} defaultValue={zip} disabled={!canEdit} required={false} />
        </div>
        {stores.map((s) => (
          <div key={s.retailer} className="card" style={{ marginBottom: 0 }}>
            <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
              <input type="checkbox" name={`${s.retailer}_enabled`} defaultChecked={s.enabled} disabled={!canEdit} style={{ width: "auto" }} />
              Use {RETAILER_LABEL[s.retailer]}
              <a className="note" href={STORE_FINDER[s.retailer]} target="_blank" rel="noreferrer" style={{ fontWeight: 400, marginLeft: "auto" }}>Store finder</a>
            </label>
            <div className="grid2">
              <div>
                <label htmlFor={`${s.retailer}_number`}>Store number</label>
                <input id={`${s.retailer}_number`} name={`${s.retailer}_number`} inputMode="numeric" defaultValue={s.storeNumber ?? ""} disabled={!canEdit} />
              </div>
              <div>
                <label htmlFor={`${s.retailer}_name`}>Store name (for your reference)</label>
                <input id={`${s.retailer}_name`} name={`${s.retailer}_name`} placeholder="e.g. Lancaster" defaultValue={s.storeName ?? ""} disabled={!canEdit} />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="card stack">
        <h2>Monthly lookup limit</h2>
        <p className="note" style={{ marginTop: 0 }}>
          Each item checked at one store is one lookup. Refreshes stop once this limit is reached for the month. Used so far this month: <strong>{used}</strong>.
        </p>
        <div style={{ maxWidth: 200 }}>
          <label htmlFor="monthlyLimit">Lookups per month</label>
          <input id="monthlyLimit" name="monthlyLimit" inputMode="numeric" defaultValue={String(limit)} disabled={!canSetLimit} />
        </div>
        {!canSetLimit ? <p className="note">Only an owner can change the limit.</p> : null}
      </div>
      {canEdit ? <SubmitButton pendingText="Saving…">Save</SubmitButton> : null}
    </form>
  );
}
