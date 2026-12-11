"use client";

import Link from "next/link";
import { useActionState } from "react";
import { saveItemAction, deleteItemAction } from "../pricing-actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { RETAILER_LABEL } from "@/lib/retailers";
import { formatCents, formatPercentBp } from "@/lib/money";
import type { Retailer } from "@/db/schema";

export type ItemFormData = {
  id: number | null;
  name: string;
  unit: string;
  categoryId: number | null;
  markupOverride: string;
  labor: string;
  costSource: string;
  manualCost: string;
  notes: string;
  links: Record<Retailer, string>;
  prices?: { retailer: Retailer; priceCents: number | null; pricedAt: string | null; lastError: string | null }[];
  priced?: { costCents: number | null; costFrom: string | null; markupBp: number; sellCents: number | null; laborCents: number; totalCents: number | null };
};

const RETAILERS: Retailer[] = ["homedepot", "lowes", "menards"];

export function ItemForm({ item, categories, canEdit }: { item: ItemFormData; categories: { id: number; name: string; markupBp: number }[]; canEdit: boolean }) {
  const [state, action] = useActionState(saveItemAction, {});
  const v = (k: string, fallback: string) => (state.error && state.values && k in state.values ? state.values[k] : fallback);
  return (
    <>
      {/* key: remount after a failed save so selects show what was submitted; React resets them to the first default otherwise */}
      <form key={JSON.stringify(state.values ?? {})} action={action} className="card stack">
        <input type="hidden" name="id" value={item.id ?? ""} />
        <FormMessage state={state} />
        <div className="grid2">
          <div>
            <label htmlFor="name">Item name</label>
            <input id="name" name="name" required defaultValue={v("name", item.name)} disabled={!canEdit} />
          </div>
          <div>
            <label htmlFor="unit">Unit</label>
            <input id="unit" name="unit" placeholder="ea, sheet, ft, box…" defaultValue={v("unit", item.unit)} disabled={!canEdit} />
          </div>
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="categoryId">Category</label>
            <select id="categoryId" name="categoryId" defaultValue={v("categoryId", item.categoryId ? String(item.categoryId) : "")} disabled={!canEdit}>
              <option value="">No category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({formatPercentBp(c.markupBp)})</option>)}
            </select>
            <p className="note" style={{ margin: "4px 0 0" }}><Link href="/app/categories">Manage categories</Link></p>
          </div>
          <div>
            <label htmlFor="markupOverride">Markup override (%)</label>
            <input id="markupOverride" name="markupOverride" inputMode="decimal" placeholder="Use category markup" defaultValue={v("markupOverride", item.markupOverride)} disabled={!canEdit} />
          </div>
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="costSource">Cost comes from</label>
            <select id="costSource" name="costSource" defaultValue={v("costSource", item.costSource)} disabled={!canEdit}>
              <option value="lowest">Lowest store price</option>
              {RETAILERS.map((r) => <option key={r} value={r}>{RETAILER_LABEL[r]}</option>)}
              <option value="manual">Manual cost</option>
            </select>
          </div>
          <div>
            <label htmlFor="manualCost">Manual cost ($)</label>
            <input id="manualCost" name="manualCost" inputMode="decimal" placeholder="Only for manual" defaultValue={v("manualCost", item.manualCost)} disabled={!canEdit} />
          </div>
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="labor">Labor per unit ($)</label>
            <input id="labor" name="labor" inputMode="decimal" placeholder="0.00" defaultValue={v("labor", item.labor)} disabled={!canEdit} />
            <p className="note" style={{ margin: "4px 0 0" }}>Added to the sell price; not marked up.</p>
          </div>
          <div>
            <label htmlFor="notes">Notes</label>
            <input id="notes" name="notes" defaultValue={v("notes", item.notes)} disabled={!canEdit} />
          </div>
        </div>
        <h2 style={{ marginTop: 20 }}>Store product links</h2>
        <p className="note" style={{ marginTop: 0 }}>Paste the link to this product&apos;s page at each store. Leave blank for stores that don&apos;t carry it.</p>
        {RETAILERS.map((r) => {
          const p = item.prices?.find((x) => x.retailer === r);
          return (
            <div key={r}>
              <label htmlFor={`link_${r}`}>
                {RETAILER_LABEL[r]}
                {p?.priceCents != null ? <span className="note" style={{ fontWeight: 400 }}> · {formatCents(p.priceCents)}{p.pricedAt ? ` on ${new Date(p.pricedAt).toLocaleDateString()}` : ""}</span> : null}
                {p?.lastError ? <span style={{ color: "var(--danger)", fontWeight: 400 }}> · {p.lastError}</span> : null}
              </label>
              <input id={`link_${r}`} name={`link_${r}`} type="url" placeholder={`https://www.${r === "homedepot" ? "homedepot" : r}.com/…`} defaultValue={v(`link_${r}`, item.links[r])} disabled={!canEdit} />
            </div>
          );
        })}
        {canEdit ? (
          <div className="row">
            <SubmitButton pendingText="Saving…">{item.id ? "Save changes" : "Add item"}</SubmitButton>
            <Link className="btn secondary" href="/app/items">Back to list</Link>
          </div>
        ) : <Link className="btn secondary" href="/app/items">Back to list</Link>}
      </form>
      {item.priced ? (
        <div className="card">
          <h2>Current price</h2>
          <table>
            <tbody>
              <tr><td>Cost{item.priced.costFrom ? ` (${item.priced.costFrom === "manual" ? "manual" : RETAILER_LABEL[item.priced.costFrom as Retailer]})` : ""}</td><td style={{ textAlign: "right" }}>{formatCents(item.priced.costCents)}</td></tr>
              <tr><td>Markup</td><td style={{ textAlign: "right" }}>{formatPercentBp(item.priced.markupBp)}</td></tr>
              <tr><td>Sell</td><td style={{ textAlign: "right" }}>{formatCents(item.priced.sellCents)}</td></tr>
              <tr><td>Labor</td><td style={{ textAlign: "right" }}>{formatCents(item.priced.laborCents)}</td></tr>
              <tr><td><strong>Total per {item.unit}</strong></td><td style={{ textAlign: "right" }}><strong>{formatCents(item.priced.totalCents)}</strong></td></tr>
            </tbody>
          </table>
        </div>
      ) : null}
      {item.id && canEdit ? (
        <form action={deleteItemAction} onSubmit={(e) => { if (!window.confirm(`Delete ${item.name}?`)) e.preventDefault(); }}>
          <input type="hidden" name="id" value={item.id} />
          <button className="btn danger small" type="submit">Delete item</button>
        </form>
      ) : null}
    </>
  );
}
