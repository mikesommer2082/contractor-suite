"use client";

import Link from "next/link";
import { useActionState } from "react";
import { saveItemAction, deleteItemAction } from "../pricing-actions";
import { FormMessage, SubmitButton } from "@/components/forms";
import { RETAILER_LABEL } from "@/lib/retailers";
import { formatCents, formatHours, formatPercentBp } from "@/lib/money";
import type { Retailer } from "@/db/schema";
import { CategoryPicker, type PickerCategory } from "@/components/category-picker";

export type ItemFormData = {
  id: number | null;
  name: string;
  unit: string;
  categoryId: number | null;
  markupOverride: string;
  labor: string;
  laborType: "dollars" | "hours";
  costSource: string;
  manualCost: string;
  notes: string;
  manufacturer: string;
  modelNumber: string;
  links: Record<Retailer, string>;
  // Units per store package ("" = 1).
  packs: Record<Retailer, string>;
  // Store item numbers.
  skus: Record<Retailer, string>;
  prices?: { retailer: Retailer; priceCents: number | null; unitPriceCents: number | null; pricedAt: string | null; lastError: string | null }[];
  priced?: { costCents: number | null; costFrom: string | null; markupBp: number; sellCents: number | null; laborCents: number; laborHoursX10000: number | null; totalCents: number | null };
};

const RETAILERS: Retailer[] = ["homedepot", "lowes", "menards"];

export function ItemForm({ item, categories, canEdit, stores = RETAILERS }: { item: ItemFormData; categories: PickerCategory[]; canEdit: boolean; stores?: Retailer[] }) {
  // Stores not in use stay hidden, but their saved links are sent back unchanged.
  const hidden = RETAILERS.filter((r) => !stores.includes(r));
  const sourceOpts = RETAILERS.filter((r) => stores.includes(r) || r === item.costSource);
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
            <label htmlFor="manufacturer">Manufacturer</label>
            <input id="manufacturer" name="manufacturer" placeholder="Filled in by a price refresh if left blank" defaultValue={v("manufacturer", item.manufacturer)} disabled={!canEdit} />
          </div>
          <div>
            <label htmlFor="modelNumber">Model number</label>
            <input id="modelNumber" name="modelNumber" placeholder="Filled in by a price refresh if left blank" defaultValue={v("modelNumber", item.modelNumber)} disabled={!canEdit} />
          </div>
        </div>
        <div className="grid2">
          <div>
            <CategoryPicker categories={categories} defaultId={v("categoryId", item.categoryId ? String(item.categoryId) : "")} disabled={!canEdit} />
            <p className="note" style={{ margin: "4px 0 0" }}><Link href="/app/categories">Manage categories and their order</Link></p>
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
              {sourceOpts.map((r) => <option key={r} value={r}>{RETAILER_LABEL[r]}</option>)}
              <option value="manual">Manual cost</option>
            </select>
          </div>
          <div>
            <label htmlFor="manualCost">Manual cost per unit ($)</label>
            <input id="manualCost" name="manualCost" inputMode="decimal" placeholder="Only for manual" defaultValue={v("manualCost", item.manualCost)} disabled={!canEdit} />
          </div>
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="labor">Labor per unit</label>
            <div className="row" style={{ flexWrap: "nowrap" }}>
              <input id="labor" name="labor" inputMode="decimal" placeholder="0.00" defaultValue={v("labor", item.labor)} disabled={!canEdit} />
              <select id="laborType" name="laborType" aria-label="Labor is in" defaultValue={v("laborType", item.laborType)} disabled={!canEdit} style={{ width: "auto" }}>
                <option value="dollars">dollars ($)</option>
                <option value="hours">hours</option>
              </select>
            </div>
            <p className="note" style={{ margin: "4px 0 0" }}>Dollars are added to the sell price, not marked up. Hours are multiplied by the labor rate you enter on each estimate.</p>
          </div>
          <div>
            <label htmlFor="notes">Notes</label>
            <input id="notes" name="notes" defaultValue={v("notes", item.notes)} disabled={!canEdit} />
          </div>
        </div>
        <h2 style={{ marginTop: 20 }}>Store product links</h2>
        <p className="note" style={{ marginTop: 0 }}>
          Paste the link to this product&apos;s page at {stores.length === 1 ? "the store" : "each store"}. Leave blank for stores that don&apos;t carry it.
          If the store sells it by the box, bundle or roll, enter how many {item.unit || "units"} come in that package under &quot;Units per package&quot;. The cost per unit is the store price divided by it.
        </p>
        {hidden.map((r) => (
          <span key={r} hidden>
            <input type="hidden" name={`link_${r}`} value={item.links[r]} />
            <input type="hidden" name={`sku_${r}`} value={item.skus[r]} />
            <input type="hidden" name={`pack_${r}`} value={item.packs[r]} />
          </span>
        ))}
        {stores.map((r) => {
          const p = item.prices?.find((x) => x.retailer === r);
          return (
            <div key={r}>
              <label htmlFor={`link_${r}`}>
                {RETAILER_LABEL[r]}
                {p?.priceCents != null ? <span className="note" style={{ fontWeight: 400 }}> · {formatCents(p.priceCents)}{p.unitPriceCents !== p.priceCents ? ` (${formatCents(p.unitPriceCents)} per unit)` : ""}{p.pricedAt ? ` on ${new Date(p.pricedAt).toLocaleDateString()}` : ""}</span> : null}
                {p?.lastError ? <span style={{ color: "var(--danger)", fontWeight: 400 }}> · {p.lastError}</span> : null}
              </label>
              <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-end" }}>
                <input id={`link_${r}`} name={`link_${r}`} type="url" placeholder={`https://www.${r === "homedepot" ? "homedepot" : r}.com/…`} defaultValue={v(`link_${r}`, item.links[r])} disabled={!canEdit} style={{ flex: "1 1 auto" }} />
                <div style={{ flex: "0 0 130px" }}>
                  <label htmlFor={`sku_${r}`} className="note" style={{ margin: 0, fontSize: ".8rem" }}>{r === "lowes" ? "Item #" : "SKU"}</label>
                  <input id={`sku_${r}`} name={`sku_${r}`} placeholder="Auto" defaultValue={v(`sku_${r}`, item.skus[r])} disabled={!canEdit} />
                </div>
                <div style={{ flex: "0 0 130px" }}>
                  <label htmlFor={`pack_${r}`} className="note" style={{ margin: 0, fontSize: ".8rem" }}>Units per package</label>
                  <input id={`pack_${r}`} name={`pack_${r}`} inputMode="decimal" placeholder="1" defaultValue={v(`pack_${r}`, item.packs[r])} disabled={!canEdit} />
                </div>
              </div>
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
              <tr><td>Labor</td><td style={{ textAlign: "right" }}>{item.priced.laborHoursX10000 !== null ? `${formatHours(item.priced.laborHoursX10000)} × estimate rate` : formatCents(item.priced.laborCents)}</td></tr>
              <tr><td><strong>Total per {item.unit}</strong>{item.priced.laborHoursX10000 !== null ? <span className="note"> (before labor hours)</span> : null}</td><td style={{ textAlign: "right" }}><strong>{formatCents(item.priced.totalCents)}</strong></td></tr>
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
