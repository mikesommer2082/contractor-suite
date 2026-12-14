"use client";

// The table of lines with item and assembly search, shared by the invoice editor
// (once for the original work and once per change order). Lines are owned by the parent.

import { useEffect, useMemo, useRef, useState } from "react";
import { createItemFromEstimateAction, type NewItemFields } from "@/app/app/estimate-actions";
import { estimateTotals, formatQty, lineTotals, parseQty } from "@/lib/estimate";
import { formatCents, formatHours, formatPercentBp, hoursInput, parseDollars, parseHours } from "@/lib/money";
import type { LineKind } from "@/db/schema";
import type { LineInput } from "@/server/estimates";
import { itemIdentity, searchItems } from "@/lib/item-search";
import { ItemSearchOptions, useItemSearchPrefs } from "@/components/item-search-options";

export type ItemOpt = { id: number; name: string; unit: string; categoryName: string | null; skus?: string; manufacturer?: string | null; modelNumber?: string | null; sellCents: number | null; costCents: number | null; laborCents: number; laborHoursX10000: number | null };
export type AssemblyOpt = {
  id: number; name: string; unit: string;
  materialCents: number; costCents: number; laborCents: number; laborHoursX10000: number | null;
  components: { itemId: number; qtyX1000: number }[];
  extraLaborCents: number; extraLaborHoursX10000: number | null;
};

export type EditLine = {
  key: number; kind: LineKind; itemId: number | null; assemblyId: number | null; description: string; unit: string;
  qty: string; material: string; costCents: number | null; labor: string; hours: string;
};

export type SavedLine = Omit<LineInput, "unit"> & { unit: string };

const dollars = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));
let nextKey = 1;
export const newKey = () => nextKey++;

export function toEditLine(l: SavedLine): EditLine {
  return {
    key: nextKey++, kind: l.kind, itemId: l.itemId, assemblyId: l.assemblyId ?? null, description: l.description, unit: l.unit,
    qty: l.kind === "section" ? "" : formatQty(l.qtyX1000), material: dollars(l.materialCents), costCents: l.costCents,
    labor: l.laborCents ? dollars(l.laborCents) : "", hours: hoursInput(l.laborHoursX10000),
  };
}

// Turns the editable strings back into numbers. Throws a message for the first bad field.
export function toLineInput(l: EditLine, label: string): LineInput {
  const n = (fn: () => number | null, what: string) => {
    try { return fn(); } catch { throw new Error(`${label}: ${what}`); }
  };
  return {
    kind: l.kind, itemId: l.itemId, assemblyId: l.assemblyId, description: l.description, unit: l.unit,
    qtyX1000: l.kind === "section" ? 0 : n(() => parseQty(l.qty), "quantity should be a number") ?? 0,
    materialCents: n(() => parseDollars(l.material), "price should be a dollar amount") ?? 0,
    costCents: l.costCents,
    laborCents: n(() => parseDollars(l.labor), "labor should be a dollar amount") ?? 0,
    laborHoursX10000: n(() => parseHours(l.hours), "labor hours should be a number"),
  };
}

const safe = (f: () => number | null) => { try { return f() ?? 0; } catch { return 0; } };

export function mathLine(l: EditLine) {
  return {
    kind: l.kind, qtyX1000: l.kind === "section" ? 0 : safe(() => parseQty(l.qty)), materialCents: safe(() => parseDollars(l.material)),
    costCents: l.costCents, laborCents: safe(() => parseDollars(l.labor)), laborHoursX10000: safe(() => parseHours(l.hours)) || null,
  };
}

type Props = {
  id: string; // unique per editor on the page
  lines: EditLine[];
  setLines: (fn: (ls: EditLine[]) => EditLine[]) => void;
  items: ItemOpt[];
  setItems: (fn: (items: ItemOpt[]) => ItemOpt[]) => void;
  assemblies: AssemblyOpt[];
  categories: { id: number; name: string; markupBp: number }[];
  rateCents: number | null;
  canEdit: boolean;
  emptyText?: string;
};

export function LinesEditor({ id, lines, setLines, items, setItems, assemblies, categories, rateCents, canEdit, emptyText }: Props) {
  const [search, setSearch] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [newItem, setNewItem] = useState<NewItemFields | null>(null);
  const [newItemError, setNewItemError] = useState("");
  const [newItemBusy, setNewItemBusy] = useState(false);
  const qtyRefs = useRef(new Map<number, HTMLInputElement>());
  const focusKey = useRef<number | null>(null);
  const searchId = `${id}-search`;

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const asmById = useMemo(() => new Map(assemblies.map((a) => [a.id, a])), [assemblies]);
  const prefs = useItemSearchPrefs();
  const found = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    // Assemblies only match by name, so they show when searching everything or names.
    const asms = prefs.field === "all" || prefs.field === "name"
      ? assemblies.filter((a) => words.every((w) => a.name.toLowerCase().includes(w))).slice(0, 5).map((a) => ({ type: "assembly" as const, a }))
      : [];
    const its = searchItems(items, search, prefs.field, prefs.sort).slice(0, 12).map((it) => ({ type: "item" as const, it }));
    return [...asms, ...its];
  }, [assemblies, items, search, prefs.field, prefs.sort]);

  const math = lines.map(mathLine);
  const totals = estimateTotals(math, 0, rateCents);

  useEffect(() => {
    if (focusKey.current === null) return;
    const el = qtyRefs.current.get(focusKey.current);
    if (el) { el.focus(); el.select(); }
    focusKey.current = null;
  }, [lines]);

  const update = (key: number, patch: Partial<EditLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: number) => setLines((ls) => ls.filter((l) => l.key !== key));
  const move = (key: number, dir: -1 | 1) => setLines((ls) => {
    const i = ls.findIndex((l) => l.key === key);
    const j = i + dir;
    if (j < 0 || j >= ls.length) return ls;
    const copy = [...ls];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  });
  const add = (l: Omit<EditLine, "key">) => {
    const key = nextKey++;
    if (l.kind !== "section") focusKey.current = key;
    setLines((ls) => [...ls, { ...l, key }]);
  };
  const addItem = (it: ItemOpt) => {
    add({ kind: "item", itemId: it.id, assemblyId: null, description: it.name, unit: it.unit, qty: "1", material: dollars(it.sellCents ?? 0), costCents: it.costCents, labor: it.laborHoursX10000 === null && it.laborCents ? dollars(it.laborCents) : "", hours: hoursInput(it.laborHoursX10000) });
    setSearch("");
    setHighlight(0);
  };
  const addAssembly = (a: AssemblyOpt) => {
    add({ kind: "assembly", itemId: null, assemblyId: a.id, description: a.name, unit: a.unit, qty: "1", material: dollars(a.materialCents), costCents: a.costCents, labor: a.laborCents ? dollars(a.laborCents) : "", hours: hoursInput(a.laborHoursX10000) });
    setSearch("");
    setHighlight(0);
  };
  const pick = (f: (typeof found)[number]) => (f.type === "assembly" ? addAssembly(f.a) : addItem(f.it));
  const addCustom = (description = "") => add({ kind: "custom", itemId: null, assemblyId: null, description, unit: "ea", qty: "1", material: "", costCents: null, labor: "", hours: "" });
  const addSection = () => add({ kind: "section", itemId: null, assemblyId: null, description: "New section", unit: "", qty: "", material: "", costCents: null, labor: "", hours: "" });

  const expand = (key: number) => setLines((ls) => {
    const i = ls.findIndex((l) => l.key === key);
    const l = ls[i];
    const a = l?.assemblyId != null ? asmById.get(l.assemblyId) : undefined;
    if (!l || !a) return ls;
    const q = safe(() => parseQty(l.qty));
    const parts: EditLine[] = a.components.flatMap((c) => {
      const it = itemById.get(c.itemId);
      if (!it) return [];
      return [{
        key: nextKey++, kind: "item" as const, itemId: it.id, assemblyId: null, description: it.name, unit: it.unit,
        qty: formatQty(Math.round((c.qtyX1000 * q) / 1000)), material: dollars(it.sellCents ?? 0), costCents: it.costCents,
        labor: it.laborHoursX10000 === null && it.laborCents ? dollars(it.laborCents) : "", hours: hoursInput(it.laborHoursX10000),
      }];
    });
    if (a.extraLaborCents || a.extraLaborHoursX10000) {
      parts.push({
        key: nextKey++, kind: "custom", itemId: null, assemblyId: null, description: `Labor: ${a.name}`, unit: a.unit, qty: l.qty,
        material: "", costCents: null, labor: a.extraLaborCents ? dollars(a.extraLaborCents) : "", hours: hoursInput(a.extraLaborHoursX10000),
      });
    }
    return [...ls.slice(0, i), ...parts, ...ls.slice(i + 1)];
  });

  async function saveNewItem() {
    if (!newItem) return;
    setNewItemBusy(true);
    setNewItemError("");
    try {
      const r = await createItemFromEstimateAction(newItem);
      if (r.error || !r.item) { setNewItemError(r.error ?? "Couldn't add the item."); return; }
      const it = r.item;
      setItems((list) => [...list, it].sort((a, b) => a.name.localeCompare(b.name)));
      addItem(it);
      setNewItem(null);
    } catch {
      setNewItemError("Couldn't reach the site. Try again.");
    } finally {
      setNewItemBusy(false);
    }
  }

  const ro = !canEdit;
  const num = { textAlign: "right" as const };
  const cell = { padding: "6px 4px" };

  return (
    <div className="card" style={{ padding: 0 }}>
      <div style={{ overflowX: "auto", borderRadius: "12px 12px 0 0" }}>
        <table style={{ minWidth: 760 }}>
          <thead>
            <tr>
              <th style={cell}>Description</th>
              <th style={{ ...cell, width: 80 }}>Qty</th>
              <th style={{ ...cell, width: 70 }}>Unit</th>
              <th style={{ ...cell, width: 100 }}>Price ea</th>
              <th style={{ ...cell, width: 90 }}>Labor $ ea</th>
              <th style={{ ...cell, width: 80 }}>Hrs ea</th>
              <th style={{ ...cell, width: 100, ...num }}>Total</th>
              <th style={{ ...cell, width: 96 }}></th>
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? <tr><td colSpan={8} className="note" style={{ padding: 16 }}>{emptyText ?? "No lines yet. Search your items below, or add a custom line."}</td></tr> : null}
            {lines.map((l, idx) => {
              const controls = canEdit ? (
                <td style={{ ...cell, whiteSpace: "nowrap" }}>
                  <button type="button" className="btn small secondary" aria-label="Move up" onClick={() => move(l.key, -1)}>↑</button>{" "}
                  <button type="button" className="btn small secondary" aria-label="Move down" onClick={() => move(l.key, 1)}>↓</button>{" "}
                  <button type="button" className="btn small danger" aria-label="Remove line" onClick={() => remove(l.key)}>×</button>
                </td>
              ) : <td />;
              if (l.kind === "section") {
                return (
                  <tr key={l.key} style={{ background: "var(--soft)" }}>
                    <td colSpan={6} style={cell}><input aria-label="Section heading" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} disabled={ro} style={{ fontWeight: 700 }} /></td>
                    <td style={{ ...cell, ...num, fontWeight: 700 }}>{formatCents(totals.sectionTotals.get(idx) ?? 0)}</td>
                    {controls}
                  </tr>
                );
              }
              const t = lineTotals(math[idx], rateCents);
              const a = l.kind === "assembly" && l.assemblyId !== null ? asmById.get(l.assemblyId) : undefined;
              return (
                <tr key={l.key}>
                  <td style={cell}>
                    <input aria-label="Description" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} disabled={ro} />
                    {l.kind === "custom" ? <div className="note" style={{ fontSize: ".75rem" }}>Custom line</div> : null}
                    {l.kind === "assembly" ? (
                      <div className="note" style={{ fontSize: ".75rem", marginTop: 2 }}>
                        Assembly{a ? ` · ${a.components.length} items` : ""}
                        {canEdit && a ? <>{" "}<button type="button" className="btn small secondary" onClick={() => expand(l.key)}>Show as separate items</button></> : null}
                      </div>
                    ) : null}
                  </td>
                  <td style={cell}><input aria-label="Quantity" inputMode="decimal" value={l.qty} ref={(el) => { if (el) qtyRefs.current.set(l.key, el); else qtyRefs.current.delete(l.key); }} onChange={(e) => update(l.key, { qty: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); document.getElementById(searchId)?.focus(); } }} disabled={ro} /></td>
                  <td style={cell}><input aria-label="Unit" value={l.unit} onChange={(e) => update(l.key, { unit: e.target.value })} disabled={ro} /></td>
                  <td style={cell}><input aria-label="Price each" inputMode="decimal" value={l.material} onChange={(e) => update(l.key, { material: e.target.value })} disabled={ro} /></td>
                  <td style={cell}><input aria-label="Labor dollars each" inputMode="decimal" value={l.labor} onChange={(e) => update(l.key, { labor: e.target.value })} disabled={ro} /></td>
                  <td style={cell}><input aria-label="Labor hours each" inputMode="decimal" value={l.hours} onChange={(e) => update(l.key, { hours: e.target.value })} disabled={ro} /></td>
                  <td style={{ ...cell, ...num }}>
                    {formatCents(t.total)}
                    {t.labor ? <div className="note" style={{ fontSize: ".75rem" }}>incl. {formatCents(t.labor)} labor</div> : null}
                  </td>
                  {controls}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canEdit ? (
        <div style={{ padding: 12, borderTop: "1px solid var(--line)", position: "relative" }}>
          <div className="row">
            <input
              id={searchId}
              placeholder="Type an item or assembly name and press Enter to add it"
              value={search}
              autoComplete="off"
              onChange={(e) => { setSearch(e.target.value); setHighlight(0); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setHighlight((h) => Math.min(h + 1, found.length)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
                else if (e.key === "Escape") setSearch("");
                else if (e.key === "Enter" && search.trim()) {
                  e.preventDefault();
                  if (highlight < found.length) pick(found[highlight]);
                  else { addCustom(search.trim()); setSearch(""); }
                }
              }}
              style={{ flex: "1 1 260px", width: "auto" }}
            />
            <ItemSearchOptions {...prefs} idPrefix={id} />
            <button type="button" className="btn small secondary" onClick={() => addCustom()}>+ Custom line</button>
            <button type="button" className="btn small secondary" onClick={addSection}>+ Section heading</button>
          </div>
          {newItem ? (
            <div className="card stack" style={{ background: "var(--soft)", marginTop: 12, marginBottom: 0 }}>
              <strong>New item for the pricing database</strong>
              {newItemError ? <p className="error" role="alert">{newItemError}</p> : null}
              <div className="grid2">
                <div><label htmlFor={`${id}-ni-name`}>Item name</label><input id={`${id}-ni-name`} value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} /></div>
                <div className="grid2">
                  <div><label htmlFor={`${id}-ni-unit`}>Unit</label><input id={`${id}-ni-unit`} value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} /></div>
                  <div>
                    <label htmlFor={`${id}-ni-cat`}>Category</label>
                    <select id={`${id}-ni-cat`} value={newItem.categoryId} onChange={(e) => setNewItem({ ...newItem, categoryId: e.target.value })}>
                      <option value="">No category</option>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({formatPercentBp(c.markupBp)})</option>)}
                    </select>
                  </div>
                </div>
                <div><label htmlFor={`${id}-ni-cost`}>Your cost per unit ($)</label><input id={`${id}-ni-cost`} inputMode="decimal" value={newItem.cost} onChange={(e) => setNewItem({ ...newItem, cost: e.target.value })} autoFocus /></div>
                <div>
                  <label htmlFor={`${id}-ni-labor`}>Labor per unit</label>
                  <div className="row" style={{ flexWrap: "nowrap" }}>
                    <input id={`${id}-ni-labor`} inputMode="decimal" value={newItem.labor} onChange={(e) => setNewItem({ ...newItem, labor: e.target.value })} placeholder="0" />
                    <select aria-label="Labor is in" value={newItem.laborType} onChange={(e) => setNewItem({ ...newItem, laborType: e.target.value })} style={{ width: "auto" }}>
                      <option value="hours">hours</option>
                      <option value="dollars">dollars ($)</option>
                    </select>
                  </div>
                </div>
              </div>
              <div className="row">
                <button type="button" className="btn" disabled={newItemBusy} onClick={() => void saveNewItem()}>{newItemBusy ? "Adding…" : "Add to database and invoice"}</button>
                <button type="button" className="btn secondary" onClick={() => setNewItem(null)}>Cancel</button>
              </div>
            </div>
          ) : null}
          {search.trim() ? (
            <div className="card" role="listbox" style={{ position: "absolute", left: 12, right: 12, zIndex: 20, padding: 4, marginTop: 4, maxHeight: 360, overflowY: "auto", boxShadow: "0 6px 20px rgba(0,0,0,.12)" }}>
              {found.map((f, i) => (
                <div key={f.type === "assembly" ? `a${f.a.id}` : f.it.id} role="option" aria-selected={i === highlight} onMouseDown={(e) => { e.preventDefault(); pick(f); }} onMouseEnter={() => setHighlight(i)}
                  style={{ padding: "8px 10px", borderRadius: 6, cursor: "pointer", background: i === highlight ? "var(--brand-soft)" : undefined, display: "flex", justifyContent: "space-between", gap: 12 }}>
                  {f.type === "assembly" ? (
                    <>
                      <span><span className="pill" style={{ marginRight: 6 }}>Assembly</span>{f.a.name} <span className="note">{f.a.components.length} items · per {f.a.unit}</span></span>
                      <span>{formatCents(f.a.materialCents + f.a.laborCents)}{f.a.laborHoursX10000 !== null ? ` + ${formatHours(f.a.laborHoursX10000)}` : ""}</span>
                    </>
                  ) : (
                    <>
                      <span>{f.it.name} <span className="note">{f.it.categoryName ?? ""} · {f.it.unit}</span>{itemIdentity(f.it) ? <div className="note" style={{ fontSize: ".78rem" }}>{itemIdentity(f.it)}</div> : null}</span>
                      <span>{formatCents(f.it.sellCents)}{f.it.laborHoursX10000 !== null ? ` + ${formatHours(f.it.laborHoursX10000)}` : f.it.laborCents ? ` + ${formatCents(f.it.laborCents)}` : ""}</span>
                    </>
                  )}
                </div>
              ))}
              <div role="option" aria-selected={highlight === found.length} onMouseDown={(e) => { e.preventDefault(); addCustom(search.trim()); setSearch(""); }} onMouseEnter={() => setHighlight(found.length)}
                style={{ padding: "8px 10px", borderRadius: 6, cursor: "pointer", background: highlight === found.length ? "var(--brand-soft)" : undefined }}>
                Add &ldquo;{search.trim()}&rdquo; to this invoice only
              </div>
              <div role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); setNewItem({ name: search.trim(), unit: "ea", categoryId: "", cost: "", labor: "", laborType: "hours", link: "" }); setNewItemError(""); setSearch(""); }}
                style={{ padding: "8px 10px", borderRadius: 6, cursor: "pointer" }}>
                <strong>+ Add &ldquo;{search.trim()}&rdquo; to the pricing database</strong> <span className="note">(saved for future use)</span>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      <div style={{ padding: "8px 12px", borderTop: "1px solid var(--line)", textAlign: "right" }}>
        Subtotal <strong>{formatCents(totals.total)}</strong>
        {totals.hoursX10000 ? <span className="note"> · {formatHours(totals.hoursX10000)}</span> : null}
      </div>
    </div>
  );
}
