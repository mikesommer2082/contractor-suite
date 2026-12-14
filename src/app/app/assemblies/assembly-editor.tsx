"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { saveAssemblyAction, deleteAssemblyAction, duplicateAssemblyAction } from "../assembly-actions";
import { formatCents, formatHours, parseDollars, parseHours } from "@/lib/money";
import { parseQty } from "@/lib/estimate";
import { priceAssembly } from "@/lib/assembly";
import { ConfirmButton } from "@/components/confirm-button";
import type { PickItem } from "./pick-item";
import { itemIdentity, searchItems } from "@/lib/item-search";
import { ItemSearchOptions, useItemSearchPrefs } from "@/components/item-search-options";

type Props = {
  canEdit: boolean;
  items: PickItem[];
  assembly: {
    id: number | null; name: string; unit: string; labor: string; laborType: "dollars" | "hours"; notes: string;
    components: { itemId: number; qty: string }[];
  };
};

type Row = { key: number; itemId: number; qty: string };
let nextKey = 1;

export function AssemblyEditor({ canEdit, items, assembly }: Props) {
  const router = useRouter();
  const [name, setName] = useState(assembly.name);
  const [unit, setUnit] = useState(assembly.unit);
  const [labor, setLabor] = useState(assembly.labor);
  const [laborType, setLaborType] = useState(assembly.laborType);
  const [notes, setNotes] = useState(assembly.notes);
  const [rows, setRows] = useState<Row[]>(() => assembly.components.map((c) => ({ key: nextKey++, ...c })));
  const [search, setSearch] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});
  const qtyRefs = useRef(new Map<number, HTMLInputElement>());
  const focusKey = useRef<number | null>(null);
  // After adding an item, jump to its quantity box.
  useEffect(() => {
    if (focusKey.current === null) return;
    const el = qtyRefs.current.get(focusKey.current);
    if (el) { el.focus(); el.select(); }
    focusKey.current = null;
  }, [rows]);

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const prefs = useItemSearchPrefs();
  const found = useMemo(() => (search.trim() ? searchItems(items, search, prefs.field, prefs.sort).slice(0, 12) : []), [items, search, prefs.field, prefs.sort]);

  const safe = (f: () => number | null) => { try { return f() ?? 0; } catch { return 0; } };
  const extraLabor = laborType === "hours" ? { laborCents: 0, laborHoursX10000: safe(() => parseHours(labor)) || null } : { laborCents: safe(() => parseDollars(labor)), laborHoursX10000: null };
  const components = rows.flatMap((r) => {
    const it = itemById.get(r.itemId);
    if (!it) return [];
    return [{ itemId: it.id, name: it.name, unit: it.unit, qtyX1000: safe(() => parseQty(r.qty)), sellCents: it.sellCents, costCents: it.costCents, laborCents: it.laborCents, laborHoursX10000: it.laborHoursX10000 }];
  });
  const price = priceAssembly(extraLabor, components);

  const addItem = (it: PickItem) => {
    const key = nextKey++;
    focusKey.current = key;
    setRows((rs) => [...rs, { key, itemId: it.id, qty: "1" }]);
    setSearch("");
    setHighlight(0);
    setMessage({});
  };
  const update = (key: number, qty: string) => { setRows((rs) => rs.map((r) => (r.key === key ? { ...r, qty } : r))); setMessage({}); };
  const remove = (key: number) => setRows((rs) => rs.filter((r) => r.key !== key));
  const move = (key: number, dir: -1 | 1) => setRows((rs) => {
    const i = rs.findIndex((r) => r.key === key);
    const j = i + dir;
    if (j < 0 || j >= rs.length) return rs;
    const copy = [...rs];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  });

  async function save() {
    setMessage({});
    let laborCents = 0, laborHoursX10000: number | null = null;
    try {
      if (laborType === "hours") laborHoursX10000 = parseHours(labor);
      else laborCents = parseDollars(labor) ?? 0;
    } catch {
      setMessage({ error: laborType === "hours" ? "Extra labor hours must be a number like 0.5 (up to 4 decimal places)." : "Extra labor must be a dollar amount." });
      return;
    }
    const comps: { itemId: number; qtyX1000: number }[] = [];
    for (const [i, r] of rows.entries()) {
      try { comps.push({ itemId: r.itemId, qtyX1000: parseQty(r.qty) }); } catch {
        setMessage({ error: `Line ${i + 1}: quantity should be a number.` });
        return;
      }
    }
    setBusy(true);
    try {
      const res = await saveAssemblyAction(assembly.id, { name, unit, laborCents, laborHoursX10000, notes, components: comps });
      if (res.error) setMessage({ error: res.error });
      else if (!assembly.id && res.id) router.push(`/app/assemblies/${res.id}`);
      else { setMessage({ ok: "Saved." }); router.refresh(); }
    } catch {
      setMessage({ error: "Couldn't reach the site. Nothing was lost; try Save again." });
    } finally {
      setBusy(false);
    }
  }

  const ro = !canEdit;
  const cell = { padding: "6px 4px" };
  const num = { textAlign: "right" as const };

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>{assembly.id ? name || "Assembly" : "New assembly"}</h1>
        <Link className="btn secondary" href="/app/assemblies">All assemblies</Link>
      </div>
      {message.error ? <p className="error" role="alert">{message.error}</p> : message.ok ? <p className="ok" role="status">{message.ok}</p> : null}

      <div className="card stack">
        <div className="grid2">
          <div>
            <label htmlFor="a-name">Assembly name</label>
            <input id="a-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Interior wall, 8 ft" disabled={ro} autoFocus={!assembly.id} />
          </div>
          <div>
            <label htmlFor="a-unit">Priced per</label>
            <input id="a-unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="ea, ft, sq ft, room…" disabled={ro} />
          </div>
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="a-labor">Extra labor per {unit || "unit"} (optional)</label>
            <div className="row" style={{ flexWrap: "nowrap" }}>
              <input id="a-labor" inputMode="decimal" value={labor} onChange={(e) => setLabor(e.target.value)} placeholder="0" disabled={ro} />
              <select aria-label="Extra labor is in" value={laborType} onChange={(e) => setLaborType(e.target.value as "dollars" | "hours")} disabled={ro} style={{ width: "auto" }}>
                <option value="dollars">dollars ($)</option>
                <option value="hours">hours</option>
              </select>
            </div>
            <p className="note" style={{ margin: "4px 0 0" }}>On top of each item&apos;s own labor. Hours use the labor rate on the estimate.</p>
          </div>
          <div>
            <label htmlFor="a-notes">Notes</label>
            <input id="a-notes" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={ro} />
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: 0 }}>
        {/* Only the table scrolls sideways, so the search suggestions below aren't cut off. */}
        <div style={{ overflowX: "auto", borderRadius: "12px 12px 0 0" }}>
        <table style={{ minWidth: 640 }}>
          <thead>
            <tr>
              <th style={cell}>Item</th>
              <th style={{ ...cell, width: 100 }}>Qty per {unit || "unit"}</th>
              <th style={{ ...cell, width: 70 }}>Unit</th>
              <th style={{ ...cell, width: 100, ...num }}>Price ea</th>
              <th style={{ ...cell, width: 110, ...num }}>Line total</th>
              <th style={{ ...cell, width: 96 }}></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={6} className="note" style={{ padding: 16 }}>No items yet. Search below and press Enter to add one.</td></tr> : null}
            {rows.map((r) => {
              const it = itemById.get(r.itemId);
              const q = safe(() => parseQty(r.qty));
              const lineLabor = it ? Math.round((q * it.laborCents) / 1000) : 0;
              return (
                <tr key={r.key}>
                  <td style={cell}>
                    {it ? it.name : <span className="note">Item was deleted</span>}
                    {it && (it.laborCents || it.laborHoursX10000) ? (
                      <div className="note" style={{ fontSize: ".75rem" }}>labor {it.laborHoursX10000 !== null ? formatHours(it.laborHoursX10000) : formatCents(it.laborCents)} ea</div>
                    ) : null}
                  </td>
                  <td style={cell}>
                    <input aria-label={`Quantity of ${it?.name ?? "item"}`} inputMode="decimal" value={r.qty} disabled={ro}
                      ref={(el) => { if (el) qtyRefs.current.set(r.key, el); else qtyRefs.current.delete(r.key); }}
                      onChange={(e) => update(r.key, e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); document.getElementById("a-search")?.focus(); } }} />
                  </td>
                  <td style={cell}>{it?.unit ?? ""}</td>
                  <td style={{ ...cell, ...num }}>{formatCents(it?.sellCents)}</td>
                  <td style={{ ...cell, ...num }}>{it ? formatCents(Math.round((q * (it.sellCents ?? 0)) / 1000) + lineLabor) : ""}</td>
                  <td style={{ ...cell, whiteSpace: "nowrap" }}>
                    {canEdit ? (
                      <>
                        <button type="button" className="btn small secondary" aria-label="Move up" onClick={() => move(r.key, -1)}>↑</button>{" "}
                        <button type="button" className="btn small secondary" aria-label="Move down" onClick={() => move(r.key, 1)}>↓</button>{" "}
                        <button type="button" className="btn small danger" aria-label="Remove item" onClick={() => remove(r.key)}>×</button>
                      </>
                    ) : null}
                  </td>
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
              id="a-search"
              style={{ flex: "1 1 260px", width: "auto" }}
              placeholder="Type an item name and press Enter to add it"
              value={search}
              autoComplete="off"
              onChange={(e) => { setSearch(e.target.value); setHighlight(0); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setHighlight((h) => Math.min(h + 1, Math.max(found.length - 1, 0))); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
                else if (e.key === "Escape") setSearch("");
                else if (e.key === "Enter") { e.preventDefault(); if (found[highlight]) addItem(found[highlight]); }
              }}
            />
            <ItemSearchOptions {...prefs} idPrefix="a-search" />
            </div>
            {search.trim() ? (
              <div className="card" role="listbox" style={{ position: "absolute", left: 12, right: 12, zIndex: 20, padding: 4, marginTop: 4, maxHeight: 360, overflowY: "auto", boxShadow: "0 6px 20px rgba(0,0,0,.12)" }}>
                {found.length === 0 ? (
                  <div className="note" style={{ padding: "8px 10px" }}>No items match. <Link href="/app/items/new">Add it to the pricing database</Link> first.</div>
                ) : found.map((it, i) => (
                  <div key={it.id} role="option" aria-selected={i === highlight} onMouseDown={(e) => { e.preventDefault(); addItem(it); }} onMouseEnter={() => setHighlight(i)}
                    style={{ padding: "8px 10px", borderRadius: 6, cursor: "pointer", background: i === highlight ? "var(--brand-soft)" : undefined, display: "flex", justifyContent: "space-between", gap: 12 }}>
                    <span>{it.name} <span className="note">{it.categoryName ?? ""} · {it.unit}</span>{itemIdentity(it) ? <div className="note" style={{ fontSize: ".78rem" }}>{itemIdentity(it)}</div> : null}</span>
                    <span>{formatCents(it.sellCents)}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid2" style={{ alignItems: "start" }}>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Price per {unit || "unit"}</h2>
          <table>
            <tbody>
              <tr><td>Materials</td><td style={num}>{formatCents(price.materialCents)}</td></tr>
              <tr><td>Labor{price.laborHoursX10000 !== null ? <span className="note"> (+ {formatHours(price.laborHoursX10000)} at the estimate&apos;s rate)</span> : null}</td><td style={num}>{formatCents(price.laborCents)}</td></tr>
              <tr><td><strong>Total</strong>{price.laborHoursX10000 !== null ? <span className="note"> (before labor hours)</span> : null}</td><td style={{ ...num, fontWeight: 700 }}>{formatCents(price.materialCents + price.laborCents)}</td></tr>
              <tr><td className="note">Your material cost</td><td style={num} className="note">{formatCents(price.costCents)}</td></tr>
            </tbody>
          </table>
          {price.unpriced ? <p className="note" style={{ marginBottom: 0 }}>{price.unpriced} item{price.unpriced === 1 ? " has" : "s have"} no price yet and count as $0.</p> : null}
        </div>
        {canEdit ? (
          <div className="card stack">
            <button type="button" className="btn" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : assembly.id ? "Save changes" : "Save assembly"}</button>
            {assembly.id ? (
              <div className="row">
                <form action={duplicateAssemblyAction}><input type="hidden" name="id" value={assembly.id} /><button className="btn small secondary" type="submit">Make a copy</button></form>
                <form action={deleteAssemblyAction}>
                  <input type="hidden" name="id" value={assembly.id} />
                  <ConfirmButton className="btn small danger" message={`Delete the assembly ${name}? Estimates that already use it keep their lines.`}>Delete assembly</ConfirmButton>
                </form>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
