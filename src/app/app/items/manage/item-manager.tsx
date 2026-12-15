"use client";

// Pricing > Edit all items: a spreadsheet of the whole pricing database.
// Pick a category and sub-category at the top to show only those items; each row starts
// with its own category and sub-category. Arrow keys and Enter move between cells.

import { PricingViews } from "@/components/pricing-views";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { saveManagerRowsAction, deleteItemsAction, type ManagerRow } from "../../pricing-actions";
import { formatCents, formatPercentBp } from "@/lib/money";
import { matchesSearch, sortItems, type Searchable } from "@/lib/item-search";
import { ItemSearchOptions, useItemSearchPrefs } from "@/components/item-search-options";
import type { Retailer } from "@/db/schema";

export type ManagerItem = Omit<ManagerRow, "key"> & { id: number; costCents: number | null; sellCents: number | null };
export type GridCategory = { id: number; name: string; parentId: number | null; markupBp: number };
type Row = ManagerRow & { costCents: number | null; sellCents: number | null; dirty: boolean; error?: string };
type Field = keyof Omit<ManagerRow, "key" | "id">;

let seq = 1;
const blank = (categoryId = ""): Row => ({
  key: `new-${seq++}`, id: null, name: "", unit: "ea", categoryId, costSource: "manual", manualCost: "", markupOverride: "",
  labor: "", laborType: "hours", notes: "", manufacturer: "", modelNumber: "", homedepot: "", lowes: "", menards: "", pack_homedepot: "", pack_lowes: "", pack_menards: "", sku_homedepot: "", sku_lowes: "", sku_menards: "", costCents: null, sellCents: null, dirty: true,
});

// Editable columns after Category and Sub-category, in order.
type Col = { f: Field; store?: Retailer; label: string; w: number; kind?: "select"; opts?: [string, string][]; attrs?: React.InputHTMLAttributes<HTMLInputElement>; title?: string };
const COLS: Col[] = [
  { f: "name", label: "Item name", w: 230, attrs: { placeholder: "Item name" } },
  { f: "unit", label: "Unit", w: 60 },
  { f: "manufacturer", label: "Manufacturer", w: 120 },
  { f: "modelNumber", label: "Model #", w: 110 },
  { f: "costSource", label: "Cost from", w: 120, kind: "select", opts: [["lowest", "Lowest store"], ["homedepot", "Home Depot"], ["lowes", "Lowe's"], ["menards", "Menards"], ["manual", "Manual"]] },
  { f: "manualCost", label: "Manual $", w: 80, attrs: { inputMode: "decimal" } },
  { f: "markupOverride", label: "Markup %", w: 80, attrs: { inputMode: "decimal", placeholder: "category" }, title: "Leave blank to use the category's markup" },
  { f: "labor", label: "Labor", w: 70, attrs: { inputMode: "decimal" } },
  { f: "laborType", label: "Labor in", w: 76, kind: "select", opts: [["hours", "hours"], ["dollars", "$"]] },
  { f: "sku_homedepot", store: "homedepot", label: "HD SKU", w: 90 },
  { f: "pack_homedepot", store: "homedepot", label: "HD per pkg", w: 66, attrs: { inputMode: "decimal", placeholder: "1" }, title: "Units per package" },
  { f: "homedepot", store: "homedepot", label: "Home Depot link", w: 190, attrs: { type: "url" } },
  { f: "sku_lowes", store: "lowes", label: "Lowe's item #", w: 90 },
  { f: "pack_lowes", store: "lowes", label: "Lowe's per pkg", w: 66, attrs: { inputMode: "decimal", placeholder: "1" }, title: "Units per package" },
  { f: "lowes", store: "lowes", label: "Lowe's link", w: 190, attrs: { type: "url" } },
  { f: "sku_menards", store: "menards", label: "Menards SKU", w: 90 },
  { f: "pack_menards", store: "menards", label: "Menards per pkg", w: 66, attrs: { inputMode: "decimal", placeholder: "1" }, title: "Units per package" },
  { f: "menards", store: "menards", label: "Menards link", w: 190, attrs: { type: "url" } },
  { f: "notes", label: "Notes", w: 180 },
];
const MAIN_W = 150, SUB_W = 140, CHECK_W = 34, NUM_W = 80;
const RETAILER_SET = new Set<string>(["homedepot", "lowes", "menards"]);
const SOURCE_LABEL: Record<string, string> = { lowest: "Lowest store", homedepot: "Home Depot", lowes: "Lowe's", menards: "Menards", manual: "Manual" };

export function ItemManager({ items, categories, canEdit, stores = ["homedepot", "lowes", "menards"] }: { items: ManagerItem[]; categories: GridCategory[]; canEdit: boolean; stores?: Retailer[] }) {
  // Only the stores in use get columns; hidden stores' values still ride along on save.
  const cols = COLS.filter((c) => !c.store || stores.includes(c.store));
  const TABLE_W = CHECK_W + MAIN_W + SUB_W + cols.reduce((a, c) => a + c.w, 0) + 2 * NUM_W;
  const sourceOpts = (current: string): [string, string][] =>
    ["lowest", "homedepot", "lowes", "menards", "manual"].filter((v) => !(RETAILER_SET.has(v) && !stores.includes(v as Retailer)) || v === current).map((v) => [v, SOURCE_LABEL[v]]);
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
  // Which part of the database is shown: "" = everything, "none" = no category.
  const [mainPick, setMainPick] = useState("");
  const [subPick, setSubPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});
  const prefs = useItemSearchPrefs();

  const mains = useMemo(() => categories.filter((c) => c.parentId === null), [categories]);
  const subsOf = useMemo(() => {
    const m = new Map<number, GridCategory[]>();
    for (const c of categories) if (c.parentId !== null) m.set(c.parentId, [...(m.get(c.parentId) ?? []), c]);
    return m;
  }, [categories]);
  const catById = useMemo(() => new Map(categories.map((c) => [String(c.id), c])), [categories]);
  // A row's category id split into main and sub.
  const split = (categoryId: string) => {
    const c = catById.get(categoryId);
    if (!c) return { main: "", sub: "" };
    return c.parentId === null ? { main: String(c.id), sub: "" } : { main: String(c.parentId), sub: String(c.id) };
  };
  const inPick = (categoryId: string) => {
    if (!mainPick) return true;
    const { main, sub } = split(categoryId);
    if (mainPick === "none") return main === "";
    if (main !== mainPick) return false;
    if (!subPick) return true;
    return subPick === "none" ? sub === "" : sub === subPick;
  };

  const shown = useMemo(() => {
    const searchable = (r: Omit<ManagerRow, "key">): Searchable => ({
      name: r.name, categoryName: `${catById.get(r.categoryId)?.name ?? ""} ${r.notes}`, manufacturer: r.manufacturer, modelNumber: r.modelNumber,
      skus: [r.sku_homedepot, r.sku_lowes, r.sku_menards].filter(Boolean).join(" "),
    });
    // Filter and sort by the saved values, so a row doesn't jump or vanish while you edit it. New rows stay on top.
    const saved = new Map(items.map((i) => [i.id, i]));
    const base = (r: Row) => (r.id !== null && saved.has(r.id) ? saved.get(r.id)! : r);
    const keyed = rows
      .filter((r) => r.id === null || (inPick(base(r).categoryId) && matchesSearch(searchable(base(r)), filter, prefs.field)))
      .map((r) => ({ r, ...searchable(base(r)) }));
    const fresh = keyed.filter((k) => k.r.id === null).map((k) => k.r);
    return [...fresh, ...sortItems(keyed.filter((k) => k.r.id !== null), prefs.sort).map((k) => k.r)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter, catById, items, prefs.field, prefs.sort, mainPick, subPick]);
  const dirtyCount = rows.filter((r) => r.dirty).length;

  const set = (key: string, field: Field, value: string) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [field]: value, dirty: true, error: undefined } : r)));

  // The category a new row starts in: the one being shown.
  const pickedCategory = mainPick && mainPick !== "none" ? (subPick && subPick !== "none" ? subPick : mainPick) : "";
  const [focusNew, setFocusNew] = useState<string | null>(null);
  useEffect(() => {
    if (!focusNew) return;
    document.querySelector<HTMLInputElement>(`[data-key="${focusNew}"][data-c="2"]`)?.focus();
  }, [focusNew]);
  const addRow = () => {
    const r = blank(pickedCategory);
    setRows((rs) => [r, ...rs]);
    setFocusNew(r.key);
  };

  async function saveAll() {
    const dirty = rows.filter((r) => r.dirty && !(r.id === null && !r.name.trim()));
    if (!dirty.length || busy) return;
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

  // Spreadsheet keys: Enter / arrow up and down move rows; left and right move columns at the
  // ends of the text; Ctrl+S saves. Every cell carries data-r (row) and data-c (column).
  function onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void saveAll(); return; }
    const r = Number(el.dataset.r), c = Number(el.dataset.c);
    if (!Number.isFinite(r) || !Number.isFinite(c)) return;
    const isSelect = el.tagName === "SELECT";
    let dr = 0, dc = 0;
    if (e.key === "Enter" || (e.key === "ArrowDown" && !isSelect)) dr = e.shiftKey && e.key === "Enter" ? -1 : 1;
    else if (e.key === "ArrowUp" && !isSelect) dr = -1;
    else if (e.key === "ArrowRight" && (isSelect || (el as HTMLInputElement).selectionStart === el.value.length)) dc = 1;
    else if (e.key === "ArrowLeft" && (isSelect || ((el as HTMLInputElement).selectionStart === 0 && (el as HTMLInputElement).selectionEnd === 0))) dc = -1;
    else return;
    const next = document.querySelector<HTMLInputElement | HTMLSelectElement>(`.sheet [data-r="${r + dr}"][data-c="${c + dc}"]`);
    if (!next) return;
    e.preventDefault();
    next.focus();
    if (next instanceof HTMLInputElement) next.select();
  }

  const ro = !canEdit;
  const lockLeft = (i: number) => [CHECK_W, CHECK_W + MAIN_W, CHECK_W + MAIN_W + SUB_W][i];

  return (
    // Wider than the normal page so more columns fit on a desktop screen.
    <div style={{ position: "relative", left: "50%", transform: "translateX(-50%)", width: "min(1700px, calc(100vw - 24px))" }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
        <div className="row" style={{ gap: 16 }}>
          <h1 style={{ margin: 0 }}>Pricing database</h1>
          <PricingViews current="edit" />
        </div>
        {canEdit ? (
          <div className="row">
            <button type="button" className="btn secondary" onClick={addRow}>+ Add row</button>
            <button type="button" className="btn danger" disabled={!selected.size || busy} onClick={() => void deleteSelected()}>Delete ({selected.size})</button>
            <button type="button" className="btn" disabled={!dirtyCount || busy} onClick={() => void saveAll()}>{busy ? "Saving…" : `Save changes (${dirtyCount})`}</button>
          </div>
        ) : null}
      </div>
      <div className="card row" style={{ padding: 10, marginBottom: 10, gap: 8 }}>
        <label className="note" htmlFor="grid-main" style={{ margin: 0 }}>Category</label>
        <select id="grid-main" value={mainPick} onChange={(e) => { setMainPick(e.target.value); setSubPick(""); }} style={{ width: 190 }}>
          <option value="">All categories</option>
          {mains.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value="none">No category</option>
        </select>
        <label className="note" htmlFor="grid-sub" style={{ margin: 0 }}>Sub-category</label>
        <select id="grid-sub" value={subPick} onChange={(e) => setSubPick(e.target.value)} disabled={!mainPick || mainPick === "none"} style={{ width: 190 }}>
          <option value="">All sub-categories</option>
          {(subsOf.get(Number(mainPick)) ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          {mainPick && mainPick !== "none" ? <option value="none">None (main category only)</option> : null}
        </select>
        <input placeholder="Search these items" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ flex: "1 1 200px", width: "auto" }} />
        <ItemSearchOptions {...prefs} idPrefix="grid-search" />
        <span className="note">{shown.length} of {rows.length} items</span>
      </div>
      {message.error ? <p className="error" role="alert">{message.error}</p> : message.ok ? <p className="ok" role="status">{message.ok}</p> : null}
      <div className="sheet-wrap" onKeyDown={onKeyDown}>
        <table className="sheet" style={{ width: TABLE_W, tableLayout: "fixed" }}>
          <thead>
            <tr>
              <th className="stick" style={{ left: 0, width: CHECK_W, padding: 0, textAlign: "center" }}>
                <input type="checkbox" aria-label="Select all shown" style={{ width: "auto", height: "auto" }} checked={shown.length > 0 && shown.every((r) => selected.has(r.key))} onChange={(e) => setSelected(e.target.checked ? new Set(shown.map((r) => r.key)) : new Set())} />
              </th>
              <th className="stick" style={{ left: lockLeft(0), width: MAIN_W }}>Category</th>
              <th className="stick" style={{ left: lockLeft(1), width: SUB_W }}>Sub-category</th>
              {cols.map((c, i) => (
                <th key={c.f} title={c.title ?? c.label} className={i === 0 ? "stick stick-last" : undefined} style={{ width: c.w, ...(i === 0 ? { left: lockLeft(2) } : {}) }}>{c.label}</th>
              ))}
              <th style={{ textAlign: "right", width: NUM_W }}>Cost</th>
              <th style={{ textAlign: "right", width: NUM_W }}>Sell</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={cols.length + 5} className="note" style={{ padding: 16 }}>{rows.length ? "No items here. Pick another category, or click + Add row." : "No items yet. Click + Add row."}</td></tr>
            ) : null}
            {shown.map((r, ri) => {
              const { main, sub } = split(r.categoryId);
              const subs = subsOf.get(Number(main)) ?? [];
              const label = r.name || "new item";
              return (
                <tr key={r.key} className={r.error ? "bad" : r.dirty ? "changed" : undefined}>
                  <td className="check stick" style={{ left: 0 }}>
                    <input type="checkbox" aria-label={`Select ${label}`} checked={selected.has(r.key)} onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(r.key); else n.delete(r.key); return n; })} />
                  </td>
                  <td className="stick" style={{ left: lockLeft(0) }}>
                    <select aria-label={`Category for ${label}`} data-r={ri} data-c={0} data-key={r.key} value={main} disabled={ro} onChange={(e) => set(r.key, "categoryId", e.target.value)}>
                      <option value="">None</option>
                      {mains.map((c) => <option key={c.id} value={c.id}>{c.name} ({formatPercentBp(c.markupBp)})</option>)}
                    </select>
                  </td>
                  <td className="stick" style={{ left: lockLeft(1) }}>
                    <select aria-label={`Sub-category for ${label}`} data-r={ri} data-c={1} data-key={r.key} value={sub} disabled={ro || !main} onChange={(e) => set(r.key, "categoryId", e.target.value || main)}>
                      <option value="">{subs.length ? "None" : "—"}</option>
                      {subs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </td>
                  {cols.map((c, ci) => {
                    const common = { "aria-label": `${c.label} for ${label}`, "data-r": ri, "data-c": ci + 2, "data-key": r.key, value: r[c.f], disabled: ro };
                    return (
                      <td key={c.f} className={ci === 0 ? "stick stick-last" : undefined} style={ci === 0 ? { left: lockLeft(2) } : undefined}>
                        {c.kind === "select" ? (
                          <select {...common} onChange={(e) => set(r.key, c.f, e.target.value)}>
                            {(c.f === "costSource" ? sourceOpts(r.costSource) : c.opts!).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                          </select>
                        ) : (
                          <input {...common} {...c.attrs} onChange={(e) => set(r.key, c.f, e.target.value)} />
                        )}
                        {ci === 0 && r.error ? <div className="rowerr">{r.error}</div> : null}
                      </td>
                    );
                  })}
                  <td className="num">{r.dirty ? "" : formatCents(r.costCents)}</td>
                  <td className="num">{r.dirty ? "" : formatCents(r.sellCents)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note">
        Pick a category and sub-category to show just those items; new rows start in the one you picked. Enter or the arrow keys move between cells, Ctrl+S saves.
        Changed rows are yellow until saved. &quot;Per pkg&quot; is how many units come in the store&apos;s package (blank = 1). Prices are refreshed from the price list.
      </p>
    </div>
  );
}
