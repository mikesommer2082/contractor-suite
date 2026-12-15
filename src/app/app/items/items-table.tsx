"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { formatCents, formatHours, formatPercentBp, formatQty } from "@/lib/money";
import { RETAILER_LABEL } from "@/lib/retailers";
import { moveItemsAction, planRefreshAction, startRefreshAction } from "../pricing-actions";
import type { RefreshPlan } from "@/server/refresh";
import type { Retailer } from "@/db/schema";

type Row = {
  id: number;
  name: string;
  unit: string;
  manufacturer: string | null;
  modelNumber: string | null;
  categoryName: string | null;
  costCents: number | null;
  costFrom: string | null;
  markupBp: number;
  sellCents: number | null;
  laborCents: number;
  laborHoursX10000: number | null;
  totalCents: number | null;
  links: { retailer: Retailer; priceCents: number | null; unitPriceCents: number | null; packQtyX1000: number | null; sku: string | null; pricedAt: string | null; lastError: string | null; url: string }[];
};

const SHORT: Record<Retailer, string> = { homedepot: "HD", lowes: "Lowe's", menards: "Menards" };
const LOOKUP_PRICE_CENTS = 2;

function ago(iso: string | null) {
  if (!iso) return "";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400_000);
  return days <= 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`;
}

export function ItemsTable({ items, categories, canEdit, filtered, grouped = true, stores }: { items: Row[]; categories: { id: number; name: string }[]; canEdit: boolean; filtered: boolean; grouped?: boolean; stores: Retailer[] }) {
  const STORES = stores;
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [plan, setPlan] = useState<{ ids: number[] | "all"; plan: RefreshPlan } | null>(null);
  const [message, setMessage] = useState<{ error?: string; ok?: string } | null>(null);
  const [pending, start] = useTransition();
  const allIds = items.map((i) => i.id);
  const toggle = (id: number) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  function askRefresh(ids: number[] | "all") {
    setMessage(null);
    start(async () => {
      const r = await planRefreshAction(ids);
      if ("error" in r) setMessage({ error: r.error });
      else setPlan({ ids, plan: r });
    });
  }

  function confirmRefresh() {
    if (!plan) return;
    start(async () => {
      const r = await startRefreshAction(plan.ids);
      if (r?.error) {
        setMessage({ error: r.error });
        setPlan(null);
      }
    });
  }

  function move(categoryId: string) {
    if (!categoryId) return;
    start(async () => {
      const r = await moveItemsAction([...selected], categoryId === "none" ? null : Number(categoryId));
      setMessage(r);
      if (r.ok) setSelected(new Set());
    });
  }

  if (!items.length) {
    return (
      <div className="card">
        <p>{filtered ? "No items match." : "No items yet."}</p>
        {canEdit && !filtered ? <p className="note">Add items one at a time, or import a spreadsheet exported from the PC app.</p> : null}
      </div>
    );
  }

  return (
    <div className="card" style={{ padding: 0 }}>
      {canEdit ? (
        <div className="row" style={{ padding: 12, borderBottom: "1px solid var(--line)" }}>
          <button className="btn small" disabled={pending || selected.size === 0} onClick={() => askRefresh([...selected])}>
            Refresh selected ({selected.size})
          </button>
          <button className="btn small secondary" disabled={pending} onClick={() => askRefresh(filtered ? allIds : "all")}>
            Refresh {filtered ? "these" : "all"} ({items.length})
          </button>
          {selected.size ? (
            <select defaultValue="" onChange={(e) => move(e.target.value)} style={{ width: "auto" }} aria-label="Move to category" disabled={pending}>
              <option value="">Move to category…</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value="none">No category</option>
            </select>
          ) : null}
        </div>
      ) : null}
      {message?.error ? <p className="error" style={{ margin: 12 }}>{message.error}</p> : null}
      {message?.ok ? <p className="ok" style={{ margin: 12 }}>{message.ok}</p> : null}
      {plan ? (
        <div className="banner" style={{ margin: 12 }}>
          <p style={{ marginTop: 0 }}>
            This refresh checks <strong>{plan.plan.lookupCount}</strong> price{plan.plan.lookupCount === 1 ? "" : "s"}
            {" "}({plan.plan.byRetailer.map((r) => `${RETAILER_LABEL[r.retailer]} ${r.count}`).join(", ")}).
            {" "}At {LOOKUP_PRICE_CENTS}¢ per lookup that&apos;s about {formatCents(plan.plan.lookupCount * LOOKUP_PRICE_CENTS)} once billing starts.
            {" "}You&apos;ve used {plan.plan.monthUsed} of {plan.plan.monthLimit} lookups this month.
            {plan.plan.skippedNoStore ? ` ${plan.plan.skippedNoStore} link(s) to stores you haven't turned on will be skipped.` : ""}
          </p>
          <div className="row">
            <button className="btn small" disabled={pending || plan.plan.lookupCount === 0} onClick={confirmRefresh}>{pending ? "Starting…" : "Start refresh"}</button>
            <button className="btn small secondary" disabled={pending} onClick={() => setPlan(null)}>Cancel</button>
          </div>
        </div>
      ) : null}
      <div style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              {canEdit ? (
                <th style={{ width: 32 }}>
                  <input type="checkbox" aria-label="Select all" style={{ width: "auto" }} checked={selected.size === items.length} onChange={(e) => setSelected(e.target.checked ? new Set(allIds) : new Set())} />
                </th>
              ) : null}
              <th>Item</th>
              {STORES.map((s) => <th key={s} className="hide-sm" style={{ textAlign: "right" }}>{SHORT[s]}</th>)}
              <th style={{ textAlign: "right" }}>Cost</th>
              <th className="hide-sm" style={{ textAlign: "right" }}>Markup</th>
              <th style={{ textAlign: "right" }}>Sell</th>
              <th className="hide-sm" style={{ textAlign: "right" }}>Labor</th>
              <th style={{ textAlign: "right" }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i, idx) => {
              // A heading row each time the category changes (items arrive in category order).
              const heading = grouped && (idx === 0 || items[idx - 1].categoryName !== i.categoryName) ? (
                <tr key={`h-${i.id}`} style={{ background: "var(--soft)" }}>
                  <td colSpan={(canEdit ? 7 : 6) + STORES.length} style={{ fontWeight: 700, padding: "6px 8px" }}>{i.categoryName ?? "No category"}</td>
                </tr>
              ) : null;
              return [heading, (
              <tr key={i.id}>
                {canEdit ? (
                  <td><input type="checkbox" aria-label={`Select ${i.name}`} style={{ width: "auto" }} checked={selected.has(i.id)} onChange={() => toggle(i.id)} /></td>
                ) : null}
                <td>
                  <Link href={`/app/items/${i.id}`}>{i.name}</Link>
                  <div className="note">{[i.unit, grouped ? null : i.categoryName, i.manufacturer, i.modelNumber ? `Model ${i.modelNumber}` : null].filter(Boolean).join(" · ")}</div>
                </td>
                {STORES.map((s) => {
                  const l = i.links.find((x) => x.retailer === s);
                  return (
                    <td key={s} className="hide-sm" style={{ textAlign: "right", whiteSpace: "nowrap" }} title={l?.lastError ?? (l?.pricedAt ? `Checked ${ago(l.pricedAt)}` : "")}>
                      {!l ? <span className="note">—</span> : (
                        <>
                          <a href={l.url} target="_blank" rel="noreferrer" style={{ color: i.costFrom === s ? "var(--ok)" : undefined, fontWeight: i.costFrom === s ? 700 : 400 }}>
                            {l.priceCents === null ? "link" : formatCents(l.unitPriceCents)}
                          </a>
                          {l.packQtyX1000 ? (
                            <div className="note" style={{ fontSize: ".75rem" }} title="Store price for the package ÷ units per package">
                              {l.priceCents === null ? "" : `${formatCents(l.priceCents)} `}per {formatQty(l.packQtyX1000)}
                            </div>
                          ) : null}
                          {l.lastError ? <span title={l.lastError} style={{ color: "var(--danger)" }}> !</span> : null}
                          <div className="note" style={{ fontSize: ".75rem" }}>{ago(l.pricedAt)}</div>
                          {l.sku ? <div className="note" style={{ fontSize: ".75rem" }}>{s === "lowes" ? "Item" : "SKU"} {l.sku}</div> : null}
                        </>
                      )}
                    </td>
                  );
                })}
                <td style={{ textAlign: "right" }}>{formatCents(i.costCents)}</td>
                <td className="hide-sm" style={{ textAlign: "right" }}>{formatPercentBp(i.markupBp)}</td>
                <td style={{ textAlign: "right" }}>{formatCents(i.sellCents)}</td>
                <td className="hide-sm" style={{ textAlign: "right" }}>{i.laborHoursX10000 !== null ? formatHours(i.laborHoursX10000) : i.laborCents ? formatCents(i.laborCents) : ""}</td>
                <td style={{ textAlign: "right", fontWeight: 700 }}>
                  {formatCents(i.totalCents)}
                  {i.laborHoursX10000 ? <div className="note" style={{ fontSize: ".75rem", fontWeight: 400 }}>+ {formatHours(i.laborHoursX10000)}</div> : null}
                </td>
              </tr>
              )];
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
