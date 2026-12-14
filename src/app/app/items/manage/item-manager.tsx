"use client";

import { PricingViews } from "@/components/pricing-views";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { saveManagerRowsAction, deleteItemsAction, type ManagerRow } from "../../pricing-actions";
import { formatCents, formatPercentBp } from "@/lib/money";
import { matchesSearch, sortItems, type Searchable } from "@/lib/item-search";
import { ItemSearchOptions, useItemSearchPrefs } from "@/components/item-search-options";

export type ManagerItem = Omit<ManagerRow, "key"> & { id: number; costCents: number | null; sellCents: number | null };
type Row = ManagerRow & { costCents: number | null; sellCents: number | null; dirty: boolean; error?: string };
type Field = keyof Omit<ManagerRow, "key" | "id">;

let seq = 1;
const blank = (): Row => ({
  key: `new-${seq++}`, id: null, name: "", unit: "ea", categoryId: "", costSource: "manual", manualCost: "", markupOverride: "",
  labor: "", laborType: "hours", notes: "", manufacturer: "", modelNumber: "", homedepot: "", lowes: "", menards: "", pack_homedepot: "", pack_lowes: "", pack_menards: "", sku_homedepot: "", sku_lowes: "", sku_menards: "", costCents: null, sellCents: null, dirty: true,
});

export function ItemManager({ items, categories, canEdit }: { items: ManagerItem[]; categories: { id: number; name: string; markupBp: number }[]; canEdit: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() => items.map((i) => ({ ...i, key: `id-${i.id}`, dirty: false })));
  // When fresh data arrives from the server, refresh every row that has no unsaved edits.
  const [seenItems, setSeenItems] = useState(items);
  if (seenItems !== items) {
    setSeenItems(items);
    const fresh = new Map(items.map((i) => [i.id, i]));
    const kept = rows.filter((r) => r.dirty || (r.id !== null && fresh.has(r.id)));
    const merged = kept.map((r) => (r.dirty || r.id === null ? r : { ...fresh.get(r.id)!, key: r.key, dirty: false }));
    const known = new Set(kept.map((r) => r.id));
    const added = items.filter((i) => !known.has(i.id)).map((i) => ({ ...i, key: `id-${i.id}`, dirty: false }));
    setRows([...merged, ...added]);
  }
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});

  const prefs = useItemSearchPrefs();
  const shown = useMemo(() => {
    const catName = new Map(categories.map((c) => [String(c.id), c.name]));
    const searchable = (r: Omit<ManagerRow, "key">): Searchable => ({
      name: r.name, categoryName: `${catName.get(r.categoryId) ?? ""} ${r.notes}`, manufacturer: r.manufacturer, modelNumber: r.modelNumber,
      skus: [r.sku_homedepot, r.sku_lowes, r.sku_menards].filter(Boolean).join(" "),
    });
    // Sort by the saved values, so a row doesn't jump while you type in it. New rows stay on top.
    const saved = new Map(items.map((i) => [i.id, i]));
    const keyed = rows
      .filter((r) => r.dirty || matchesSearch(searchable(r), filter, prefs.field))
      .map((r) => ({ r, ...searchable(r.id !== null && saved.has(r.id) ? saved.get(r.id)! : r) }));
    const fresh = keyed.filter((k) => k.r.id === null).map((k) => k.r);
    return [...fresh, ...sortItems(keyed.filter((k) => k.r.id !== null), prefs.sort).map((k) => k.r)];
  }, [rows, filter, categories, items, prefs.field, prefs.sort]);
  const dirtyCount = rows.filter((r) => r.dirty).length;

  const set = (key: string, field: Field, value: string) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [field]: value, dirty: true, error: undefined } : r)));

  async function saveAll() {
    const dirty = rows.filter((r) => r.dirty && !(r.id === null && !r.name.trim()));
    if (!dirty.length) return;
    setBusy(true);
    setMessage({});
    try {
      const res = await saveManagerRowsAction(dirty.map(({ key, id, name, unit, categoryId, costSource, manualCost, markupOverride, labor, laborType, notes, manufacturer, modelNumber, homedepot, lowes, menards, pack_homedepot, pack_lowes, pack_menards, sku_homedepot, sku_lowes, sku_menards }) =>
        ({ key, id, name, unit, categoryId, costSource, manualCost, markupOverride, labor, laborType, notes, manufacturer, modelNumber, homedepot, lowes, menards, pack_homedepot, pack_lowes, pack_menards, sku_homedepot, sku_lowes, sku_menards })));
      const byKey = new Map(res.map((r) => [r.key, r]));
      const failed = res.filter((r) => r.error).length;
      setRows((rs) => rs.map((r) => {
        const x = byKey.get(r.key);
        if (!x) return r;
        return x.error ? { ...r, error: x.error } : { ...r, id: x.id ?? r.id, dirty: false, error: undefined };
      }));
      if (failed) setMessage({ error: `Saved ${res.length - failed}. ${failed} row${failed === 1 ? "" : "s"} need fixing (marked in red).` });
      else {
        setMessage({ ok: `Saved ${res.length} item${res.length === 1 ? "" : "s"}.` });
        router.refresh();
      }
    } catch {
      setMessage({ error: "Couldn't reach the site. Nothing was lost; try Save again." });
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelected() {
    const keys = [...selected];
    const ids = rows.filter((r) => keys.includes(r.key) && r.id !== null).map((r) => r.id as number);
    if (!keys.length || !window.confirm(`Delete ${keys.length} item${keys.length === 1 ? "" : "s"}? This can't be undone.`)) return;
    setBusy(true);
    const r = ids.length ? await deleteItemsAction(ids) : { ok: "Removed." };
    setBusy(false);
    setMessage(r);
    if (!r.error) {
      setRows((rs) => rs.filter((x) => !keys.includes(x.key)));
      setSelected(new Set());
      router.refresh();
    }
  }

  const ro = !canEdit;
  const inp = (r: Row, f: Field, w: number, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input aria-label={`${f} for ${r.name || "new item"}`} value={r[f]} onChange={(e) => set(r.key, f, e.target.value)} disabled={ro} style={{ width: w, padding: "6px 8px", fontSize: ".9rem" }} {...extra} />
  );
  const sel = (r: Row, f: Field, opts: [string, string][], w: number) => (
    <select aria-label={`${f} for ${r.name || "new item"}`} value={r[f]} onChange={(e) => set(r.key, f, e.target.value)} disabled={ro} style={{ width: w, padding: "6px 8px", fontSize: ".9rem" }}>
      {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  const td = { padding: "4px 4px", verticalAlign: "top" as const };

  return (
    // Wider than the normal page so more columns fit on a desktop screen.
    <div style={{ position: "relative", left: "50%", transform: "translateX(-50%)", width: "min(1600px, calc(100vw - 32px))" }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <div className="row" style={{ gap: 16 }}>
          <h1 style={{ margin: 0 }}>Pricing database</h1>
          <PricingViews current="edit" />
        </div>
      </div>
      <p className="note" style={{ marginTop: -6 }}>Edit any cell, then click Save changes. Changed rows are highlighted. &quot;Per pkg&quot; is how many units come in the store&apos;s package (blank = 1); the cost is the store price divided by it. Prices are refreshed from the price list page.</p>
      <div className="card row" style={{ padding: 12, position: "sticky", top: 0, zIndex: 3 }}>
        <input placeholder="Filter by name, category, manufacturer, model, notes or SKU" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ flex: "1 1 220px", width: "auto" }} />
        <ItemSearchOptions {...prefs} idPrefix="grid-search" />
        {canEdit ? (
          <>
            <button type="button" className="btn secondary" onClick={() => { setRows((rs) => [blank(), ...rs]); setFilter(""); }}>+ Add row</button>
            <button type="button" className="btn danger" disabled={!selected.size || busy} onClick={() => void deleteSelected()}>Delete selected ({selected.size})</button>
            <button type="button" className="btn" disabled={!dirtyCount || busy} onClick={() => void saveAll()}>{busy ? "Saving…" : `Save changes (${dirtyCount})`}</button>
          </>
        ) : null}
      </div>
      {message.error ? <p className="error" role="alert">{message.error}</p> : message.ok ? <p className="ok" role="status">{message.ok}</p> : null}
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ minWidth: 2500 }}>
          <thead>
            <tr>
              <th style={td}><input type="checkbox" aria-label="Select all" style={{ width: "auto" }} checked={shown.length > 0 && shown.every((r) => selected.has(r.key))} onChange={(e) => setSelected(e.target.checked ? new Set(shown.map((r) => r.key)) : new Set())} /></th>
              <th style={td}>Name</th><th style={td}>Unit</th><th style={td}>Manufacturer</th><th style={td}>Model #</th><th style={td}>Category</th><th style={td}>Cost from</th><th style={td}>Manual cost $</th>
              <th style={td}>Markup % (override)</th><th style={td}>Labor</th><th style={td}>Labor in</th><th style={td}>Home Depot link</th><th style={td} title="Units per package">HD per pkg</th><th style={td}>HD SKU</th><th style={td}>Lowe&apos;s link</th><th style={td} title="Units per package">Lowe&apos;s per pkg</th><th style={td}>Lowe&apos;s item #</th>
              <th style={td}>Menards link</th><th style={td} title="Units per package">Menards per pkg</th><th style={td}>Menards SKU</th><th style={td}>Notes</th><th style={{ ...td, textAlign: "right" }}>Cost</th><th style={{ ...td, textAlign: "right" }}>Sell</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? <tr><td colSpan={23} className="note" style={{ padding: 16 }}>{rows.length ? "No items match the filter." : "No items yet. Click + Add row."}</td></tr> : null}
            {shown.map((r) => (
              <tr key={r.key} style={{ background: r.error ? "var(--danger-soft)" : r.dirty ? "var(--changed)" : undefined }}>
                <td style={td}><input type="checkbox" aria-label={`Select ${r.name}`} style={{ width: "auto", marginTop: 8 }} checked={selected.has(r.key)} onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(r.key); else n.delete(r.key); return n; })} /></td>
                <td style={td}>
                  {inp(r, "name", 220, { placeholder: "Item name" })}
                  {r.error ? <div style={{ color: "var(--danger)", fontSize: ".8rem", maxWidth: 220 }}>{r.error}</div> : null}
                </td>
                <td style={td}>{inp(r, "unit", 60)}</td>
                <td style={td}>{inp(r, "manufacturer", 120)}</td>
                <td style={td}>{inp(r, "modelNumber", 110)}</td>
                <td style={td}>{sel(r, "categoryId", [["", "None"], ...categories.map((c) => [String(c.id), `${c.name} (${formatPercentBp(c.markupBp)})`] as [string, string])], 160)}</td>
                <td style={td}>{sel(r, "costSource", [["lowest", "Lowest store"], ["homedepot", "Home Depot"], ["lowes", "Lowe's"], ["menards", "Menards"], ["manual", "Manual"]], 130)}</td>
                <td style={td}>{inp(r, "manualCost", 90, { inputMode: "decimal" })}</td>
                <td style={td}>{inp(r, "markupOverride", 80, { inputMode: "decimal", placeholder: "category" })}</td>
                <td style={td}>{inp(r, "labor", 70, { inputMode: "decimal" })}</td>
                <td style={td}>{sel(r, "laborType", [["dollars", "$"], ["hours", "hours"]], 80)}</td>
                <td style={td}>{inp(r, "homedepot", 180, { type: "url" })}</td>
                <td style={td}>{inp(r, "pack_homedepot", 60, { inputMode: "decimal", placeholder: "1" })}</td>
                <td style={td}>{inp(r, "sku_homedepot", 90)}</td>
                <td style={td}>{inp(r, "lowes", 180, { type: "url" })}</td>
                <td style={td}>{inp(r, "pack_lowes", 60, { inputMode: "decimal", placeholder: "1" })}</td>
                <td style={td}>{inp(r, "sku_lowes", 90)}</td>
                <td style={td}>{inp(r, "menards", 180, { type: "url" })}</td>
                <td style={td}>{inp(r, "pack_menards", 60, { inputMode: "decimal", placeholder: "1" })}</td>
                <td style={td}>{inp(r, "sku_menards", 90)}</td>
                <td style={td}>{inp(r, "notes", 160)}</td>
                <td style={{ ...td, textAlign: "right", paddingTop: 10 }}>{r.dirty ? "" : formatCents(r.costCents)}</td>
                <td style={{ ...td, textAlign: "right", paddingTop: 10 }}>{r.dirty ? "" : formatCents(r.sellCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
