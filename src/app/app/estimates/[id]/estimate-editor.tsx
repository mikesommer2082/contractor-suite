"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { saveEstimateAction, deleteEstimateAction, duplicateEstimateAction, createItemFromEstimateAction, type NewItemFields } from "../../estimate-actions";
import { estimateTotals, formatQty, lineTotals, parseQty, STATUS_LABEL } from "@/lib/estimate";
import { formatCents, formatHours, formatPercentBp, parseDollars, parseHours, parsePercent, hoursInput } from "@/lib/money";
import { ESTIMATE_STATUSES, type LineKind } from "@/db/schema";
import type { EstimateInput, LineInput } from "@/server/estimates";
import { ConfirmButton } from "@/components/confirm-button";
import { itemIdentity, searchItems, type SearchField, type SortField } from "@/lib/item-search";
import { ItemSearchOptions, useItemSearchPrefs } from "@/components/item-search-options";
import { newInvoiceAction } from "../../invoice-actions";

type CustomerOpt = { id: number; name: string; phone: string; address: string };
type ItemOpt = { id: number; name: string; unit: string; categoryName: string | null; skus?: string; manufacturer?: string | null; modelNumber?: string | null; sellCents: number | null; costCents: number | null; laborCents: number; laborHoursX10000: number | null };
type SavedLine = Omit<LineInput, "unit"> & { unit: string };
export type AssemblyOpt = {
  id: number; name: string; unit: string;
  // Per assembly unit (labor dollars and hours include the items' labor).
  materialCents: number; costCents: number; laborCents: number; laborHoursX10000: number | null;
  components: { itemId: number; qtyX1000: number }[];
  extraLaborCents: number; extraLaborHoursX10000: number | null;
};

type EditLine = {
  key: number;
  kind: LineKind;
  itemId: number | null;
  assemblyId: number | null;
  description: string;
  unit: string;
  qty: string;
  material: string;
  costCents: number | null;
  labor: string;
  hours: string;
};

type Props = {
  canEdit: boolean;
  estimate: {
    id: number; number: number; customerId: number | null; jobName: string; jobAddress: string; estimateDate: string;
    status: string; taxBp: number; laborRateCents: number | null; notes: string; lines: SavedLine[];
  };
  customers: CustomerOpt[];
  items: ItemOpt[];
  assemblies: AssemblyOpt[];
  categories: { id: number; name: string; markupBp: number }[];
};

const dollars = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));
const hoursStr = (h: number | null) => hoursInput(h);
let nextKey = 1;

function toEdit(l: SavedLine): EditLine {
  return {
    key: nextKey++, kind: l.kind, itemId: l.itemId, assemblyId: l.assemblyId ?? null, description: l.description, unit: l.unit,
    qty: l.kind === "section" ? "" : formatQty(l.qtyX1000), material: dollars(l.materialCents), costCents: l.costCents,
    labor: l.laborCents ? dollars(l.laborCents) : "", hours: hoursStr(l.laborHoursX10000),
  };
}

// Turns the editable strings back into numbers. Throws a message for the first bad field.
function toInput(l: EditLine, i: number): LineInput {
  const n = (fn: () => number | null, what: string) => {
    try { return fn(); } catch { throw new Error(`Line ${i + 1}: ${what}`); }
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

function matches(items: ItemOpt[], text: string, field: SearchField, sort: SortField) {
  if (!text.trim()) return [];
  return searchItems(items, text, field, sort).slice(0, 12);
}

// Assemblies only match by name, so they show when searching everything or names.
function matchAssemblies(list: AssemblyOpt[], text: string, field: SearchField) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length || (field !== "all" && field !== "name")) return [];
  return list.filter((a) => words.every((w) => a.name.toLowerCase().includes(w))).slice(0, 5);
}

export function EstimateEditor({ canEdit, estimate, customers: initialCustomers, items: initialItems, assemblies, categories }: Props) {
  const [items, setItems] = useState(initialItems);
  const [newItem, setNewItem] = useState<NewItemFields | null>(null);
  const [newItemError, setNewItemError] = useState("");
  const [newItemBusy, setNewItemBusy] = useState(false);
  const [customers, setCustomers] = useState(initialCustomers);
  const [customerId, setCustomerId] = useState(estimate.customerId ? String(estimate.customerId) : "");
  const [newCust, setNewCust] = useState({ name: "", phone: "", cellPhone: "", email: "", address: "", notes: "" });
  const [jobName, setJobName] = useState(estimate.jobName);
  const [jobAddress, setJobAddress] = useState(estimate.jobAddress);
  const [estimateDate, setEstimateDate] = useState(estimate.estimateDate);
  const [status, setStatus] = useState(estimate.status);
  const [tax, setTax] = useState(estimate.taxBp ? String(estimate.taxBp / 100) : "");
  const [laborRate, setLaborRate] = useState(dollars(estimate.laborRateCents));
  const [notes, setNotes] = useState(estimate.notes);
  const [lines, setLines] = useState<EditLine[]>(() => estimate.lines.map(toEdit));
  const [search, setSearch] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [saveState, setSaveState] = useState<{ kind: "idle" | "saving" | "saved" | "error"; msg?: string }>({ kind: "idle" });
  const [showNumbers, setShowNumbers] = useState(true);
  const qtyRefs = useRef(new Map<number, HTMLInputElement>());
  const focusKey = useRef<number | null>(null);
  const first = useRef(true);
  const invoiceForm = useRef<HTMLFormElement>(null);
  const saving = useRef(false);
  const pending = useRef(false);

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const asmById = useMemo(() => new Map(assemblies.map((a) => [a.id, a])), [assemblies]);
  const prefs = useItemSearchPrefs();
  // Search results: matching assemblies first, then items.
  const found = useMemo<({ type: "assembly"; a: AssemblyOpt } | { type: "item"; it: ItemOpt })[]>(
    () => [...matchAssemblies(assemblies, search, prefs.field).map((a) => ({ type: "assembly" as const, a })), ...matches(items, search, prefs.field, prefs.sort).map((it) => ({ type: "item" as const, it }))],
    [assemblies, items, search, prefs.field, prefs.sort],
  );
  const pick = (f: (typeof found)[number]) => (f.type === "assembly" ? addAssembly(f.a) : addItem(f.it));

  // Numbers for display: parse what can be parsed, treat the rest as 0.
  const safe = (f: () => number | null) => { try { return f() ?? 0; } catch { return 0; } };
  const rateCents = safe(() => parseDollars(laborRate)) || null;
  const taxBp = safe(() => parsePercent(tax));
  const mathLines = lines.map((l) => ({
    kind: l.kind, qtyX1000: l.kind === "section" ? 0 : safe(() => parseQty(l.qty)), materialCents: safe(() => parseDollars(l.material)),
    costCents: l.costCents, laborCents: safe(() => parseDollars(l.labor)), laborHoursX10000: safe(() => parseHours(l.hours)) || null,
  }));
  const totals = estimateTotals(mathLines, taxBp, rateCents);

  function buildInput(): EstimateInput {
    let t: number | null, r: number | null;
    try { t = parsePercent(tax); } catch { throw new Error("Sales tax should be a percentage like 7.25."); }
    try { r = parseDollars(laborRate); } catch { throw new Error("Labor rate should be a dollar amount."); }
    return {
      customerId: customerId && customerId !== "new" ? Number(customerId) : null,
      newCustomer: customerId === "new" ? newCust : null,
      jobName, jobAddress, estimateDate, status, taxBp: t ?? 0, laborRateCents: r, notes,
      lines: lines.map(toInput),
    };
  }

  async function save() {
    if (saving.current) { pending.current = true; return; }
    let input: EstimateInput;
    try { input = buildInput(); } catch (e) { setSaveState({ kind: "error", msg: (e as Error).message }); return; }
    if (customerId === "new" && !newCust.name.trim()) input.newCustomer = null;
    saving.current = true;
    setSaveState({ kind: "saving" });
    try {
      const r = await saveEstimateAction(estimate.id, input);
      if (r.error) setSaveState({ kind: "error", msg: r.error });
      else {
        setSaveState({ kind: "saved" });
        if (input.newCustomer && r.customerId) {
          const id = r.customerId;
          setCustomers((cs) => [...cs, { id, name: newCust.name.trim(), phone: newCust.cellPhone || newCust.phone, address: newCust.address }].sort((a, b) => a.name.localeCompare(b.name)));
          setCustomerId(String(id));
          setNewCust({ name: "", phone: "", cellPhone: "", email: "", address: "", notes: "" });
        }
      }
    } catch {
      setSaveState({ kind: "error", msg: "Couldn't reach the site. Your changes will save when the connection is back." });
    } finally {
      saving.current = false;
      if (pending.current) { pending.current = false; void save(); }
    }
  }

  // Autosave a moment after each change.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!canEdit) return;
    if (customerId === "new" && !newCust.name.trim()) return;
    const t = setTimeout(() => void save(), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, newCust, jobName, jobAddress, estimateDate, status, tax, laborRate, notes, lines]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (saveState.kind === "saving" || saveState.kind === "error") e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [saveState.kind]);

  useEffect(() => {
    if (focusKey.current !== null) {
      const el = qtyRefs.current.get(focusKey.current);
      if (el) { el.focus(); el.select(); }
      focusKey.current = null;
    }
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
  const addAssembly = (a: AssemblyOpt) => {
    add({ kind: "assembly", itemId: null, assemblyId: a.id, description: a.name, unit: a.unit, qty: "1", material: dollars(a.materialCents), costCents: a.costCents, labor: a.laborCents ? dollars(a.laborCents) : "", hours: hoursStr(a.laborHoursX10000) });
    setSearch("");
    setHighlight(0);
  };
  // Replaces an assembly line with its items (quantities times the line's quantity).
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
        labor: it.laborHoursX10000 === null && it.laborCents ? dollars(it.laborCents) : "", hours: hoursStr(it.laborHoursX10000),
      }];
    });
    if (a.extraLaborCents || a.extraLaborHoursX10000) {
      parts.push({
        key: nextKey++, kind: "custom", itemId: null, assemblyId: null, description: `Labor: ${a.name}`, unit: a.unit, qty: l.qty,
        material: "", costCents: null, labor: a.extraLaborCents ? dollars(a.extraLaborCents) : "", hours: hoursStr(a.extraLaborHoursX10000),
      });
    }
    return [...ls.slice(0, i), ...parts, ...ls.slice(i + 1)];
  });
  const addItem = (it: ItemOpt) => {
    add({ kind: "item", itemId: it.id, assemblyId: null, description: it.name, unit: it.unit, qty: "1", material: dollars(it.sellCents ?? 0), costCents: it.costCents, labor: it.laborHoursX10000 === null && it.laborCents ? dollars(it.laborCents) : "", hours: hoursStr(it.laborHoursX10000) });
    setSearch("");
    setHighlight(0);
  };
  const openNewItem = (name: string) => {
    setNewItem({ name, unit: "ea", categoryId: "", cost: "", labor: "", laborType: "hours", link: "" });
    setNewItemError("");
    setSearch("");
  };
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
  const addCustom = (description = "") => add({ kind: "custom", itemId: null, assemblyId: null, description, unit: "ea", qty: "1", material: "", costCents: null, labor: "", hours: "" });
  const addSection = () => add({ kind: "section", itemId: null, assemblyId: null, description: "New section", unit: "", qty: "", material: "", costCents: null, labor: "", hours: "" });

  // Has the item's price in the database moved since the line was added?
  function priceChange(l: EditLine) {
    let it: { sellCents: number | null; costCents: number | null; laborCents: number; laborHoursX10000: number | null } | undefined;
    if (l.kind === "item" && l.itemId !== null) it = itemById.get(l.itemId);
    else if (l.kind === "assembly" && l.assemblyId !== null) {
      const a = asmById.get(l.assemblyId);
      // Assembly labor can be dollars and hours together.
      if (a) {
        const mat = safe(() => parseDollars(l.material)), lab = safe(() => parseDollars(l.labor)), hrs = safe(() => parseHours(l.hours)) || null;
        if (mat === a.materialCents && lab === a.laborCents && hrs === a.laborHoursX10000) return null;
        return { sellCents: a.materialCents, costCents: a.costCents, laborCents: a.laborCents, laborHoursX10000: a.laborHoursX10000, both: true };
      }
    }
    if (!it || it.sellCents === null) return null;
    const mat = safe(() => parseDollars(l.material));
    const lab = safe(() => parseDollars(l.labor));
    const hrs = safe(() => parseHours(l.hours)) || null;
    const itLab = it.laborHoursX10000 === null ? it.laborCents : 0;
    if (mat === it.sellCents && lab === itLab && hrs === it.laborHoursX10000) return null;
    return { ...it, both: false };
  }

  const ro = !canEdit;
  const selectedCustomer = customers.find((c) => String(c.id) === customerId);
  const numStyle = { textAlign: "right" as const };
  const cell = { padding: "6px 4px" };

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Estimate #{estimate.number}</h1>
        <div className="row">
          <span className="note" role="status" style={{ minWidth: 90 }}>
            {saveState.kind === "saving" ? "Saving…" : saveState.kind === "saved" ? "All changes saved" : ""}
          </span>
          <a className="btn secondary" href={`/app/estimates/${estimate.id}/print`} target="_blank" rel="noreferrer">Print / PDF</a>
          <Link className="btn secondary" href="/app/estimates">All estimates</Link>
        </div>
      </div>
      {saveState.kind === "error" ? <p className="error" role="alert">Not saved: {saveState.msg}</p> : null}

      <div className="card stack">
        <div className="grid2">
          <div>
            <label htmlFor="customer">Customer</label>
            <select id="customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)} disabled={ro}>
              <option value="">Choose a customer…</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>)}
              <option value="new">+ New customer…</option>
            </select>
            {selectedCustomer ? <p className="note" style={{ margin: "4px 0 0" }}><Link href={`/app/customers/${selectedCustomer.id}`}>Customer page</Link>{selectedCustomer.address ? ` · ${selectedCustomer.address}` : ""}</p> : null}
          </div>
          <div className="grid2">
            <div>
              <label htmlFor="estimateDate">Date</label>
              <input id="estimateDate" type="date" value={estimateDate} onChange={(e) => setEstimateDate(e.target.value)} disabled={ro} />
            </div>
            <div>
              <label htmlFor="status">Status</label>
              <select id="status" value={status} onChange={(e) => setStatus(e.target.value)} disabled={ro}>
                {ESTIMATE_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </div>
          </div>
        </div>
        {customerId === "new" ? (
          <div className="card stack" style={{ background: "var(--soft)", marginBottom: 0 }}>
            <strong>New customer</strong>
            <div className="grid2">
              <div><label htmlFor="nc-name">Name</label><input id="nc-name" value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} autoFocus /></div>
              <div><label htmlFor="nc-email">Email</label><input id="nc-email" type="email" value={newCust.email} onChange={(e) => setNewCust({ ...newCust, email: e.target.value })} /></div>
              <div><label htmlFor="nc-phone">Phone</label><input id="nc-phone" type="tel" value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} /></div>
              <div><label htmlFor="nc-cell">Cell phone</label><input id="nc-cell" type="tel" value={newCust.cellPhone} onChange={(e) => setNewCust({ ...newCust, cellPhone: e.target.value })} /></div>
            </div>
            <div><label htmlFor="nc-address">Address</label><input id="nc-address" value={newCust.address} onChange={(e) => setNewCust({ ...newCust, address: e.target.value })} /></div>
            <p className="note" style={{ margin: 0 }}>Saved to your customers as soon as you type a name.</p>
          </div>
        ) : null}
        <div className="grid2">
          <div>
            <label htmlFor="jobName">Job name</label>
            <input id="jobName" value={jobName} onChange={(e) => setJobName(e.target.value)} placeholder="e.g. Back deck" disabled={ro} />
          </div>
          <div>
            <label htmlFor="jobAddress">Job address</label>
            <input id="jobAddress" value={jobAddress} onChange={(e) => setJobAddress(e.target.value)} placeholder="If different from the customer's" disabled={ro} />
          </div>
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="tax">Sales tax on materials (%)</label>
            <input id="tax" inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} placeholder="0" disabled={ro} />
          </div>
          <div>
            <label htmlFor="laborRate">Labor rate ($ per hour)</label>
            <input id="laborRate" inputMode="decimal" value={laborRate} onChange={(e) => setLaborRate(e.target.value)} placeholder="For items with labor in hours" disabled={ro} />
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: 0 }}>
        {/* Only the table scrolls sideways, so the search suggestions below aren't cut off. */}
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
              <th style={{ ...cell, width: 100, ...numStyle }}>Total</th>
              <th style={{ ...cell, width: 96 }}></th>
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? (
              <tr><td colSpan={8} className="note" style={{ padding: 16 }}>No lines yet. Search your items below, or add a custom line or a section heading.</td></tr>
            ) : null}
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
                    <td colSpan={6} style={cell}>
                      <input aria-label="Section heading" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} disabled={ro} style={{ fontWeight: 700 }} />
                    </td>
                    <td style={{ ...cell, ...numStyle, fontWeight: 700 }}>{formatCents(totals.sectionTotals.get(idx) ?? 0)}</td>
                    {controls}
                  </tr>
                );
              }
              const t = lineTotals(mathLines[idx], rateCents);
              const changed = priceChange(l);
              return (
                <tr key={l.key}>
                  <td style={cell}>
                    <input aria-label="Description" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} disabled={ro} />
                    {changed ? (
                      <div className="note" style={{ fontSize: ".8rem", marginTop: 2 }}>
                        Database price is now {formatCents(changed.sellCents)}
                        {changed.laborHoursX10000 !== null ? ` + ${formatHours(changed.laborHoursX10000)}` : changed.laborCents ? ` + ${formatCents(changed.laborCents)} labor` : ""}.{" "}
                        {canEdit ? <button type="button" className="btn small secondary" onClick={() => update(l.key, { material: dollars(changed.sellCents), costCents: changed.costCents, labor: (changed.both || changed.laborHoursX10000 === null) && changed.laborCents ? dollars(changed.laborCents) : "", hours: hoursStr(changed.laborHoursX10000) })}>Update</button> : null}
                      </div>
                    ) : l.kind === "custom" ? <div className="note" style={{ fontSize: ".75rem" }}>Custom line</div> : null}
                    {l.kind === "assembly" ? (
                      <div className="note" style={{ fontSize: ".75rem", marginTop: 2 }}>
                        Assembly{l.assemblyId !== null && asmById.get(l.assemblyId) ? ` · ${asmById.get(l.assemblyId)!.components.length} items` : ""}
                        {canEdit && l.assemblyId !== null && asmById.get(l.assemblyId) ? <>{" "}<button type="button" className="btn small secondary" onClick={() => expand(l.key)} title="Replace this line with the assembly's items">Show as separate items</button></> : null}
                      </div>
                    ) : null}
                  </td>
                  <td style={cell}><input aria-label="Quantity" inputMode="decimal" value={l.qty} ref={(el) => { if (el) qtyRefs.current.set(l.key, el); else qtyRefs.current.delete(l.key); }} onChange={(e) => update(l.key, { qty: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); document.getElementById("item-search")?.focus(); } }} disabled={ro} /></td>
                  <td style={cell}><input aria-label="Unit" value={l.unit} onChange={(e) => update(l.key, { unit: e.target.value })} disabled={ro} /></td>
                  <td style={cell}><input aria-label="Price each" inputMode="decimal" value={l.material} onChange={(e) => update(l.key, { material: e.target.value })} disabled={ro} /></td>
                  <td style={cell}><input aria-label="Labor dollars each" inputMode="decimal" value={l.labor} onChange={(e) => update(l.key, { labor: e.target.value })} disabled={ro} /></td>
                  <td style={cell}><input aria-label="Labor hours each" inputMode="decimal" value={l.hours} onChange={(e) => update(l.key, { hours: e.target.value })} disabled={ro} /></td>
                  <td style={{ ...cell, ...numStyle }}>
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
                id="item-search"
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
              <ItemSearchOptions {...prefs} idPrefix="item-search" />
              <button type="button" className="btn small secondary" onClick={() => addCustom()}>+ Custom line</button>
              <button type="button" className="btn small secondary" onClick={addSection}>+ Section heading</button>
            </div>
            {newItem ? (
              <div className="card stack" style={{ background: "var(--soft)", marginTop: 12, marginBottom: 0 }}>
                <strong>New item for the pricing database</strong>
                {newItemError ? <p className="error" role="alert">{newItemError}</p> : null}
                <div className="grid2">
                  <div><label htmlFor="ni-name">Item name</label><input id="ni-name" value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} /></div>
                  <div className="grid2">
                    <div><label htmlFor="ni-unit">Unit</label><input id="ni-unit" value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} /></div>
                    <div>
                      <label htmlFor="ni-cat">Category</label>
                      <select id="ni-cat" value={newItem.categoryId} onChange={(e) => setNewItem({ ...newItem, categoryId: e.target.value })}>
                        <option value="">No category</option>
                        {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({formatPercentBp(c.markupBp)})</option>)}
                      </select>
                    </div>
                  </div>
                  <div><label htmlFor="ni-cost">Your cost per unit ($)</label><input id="ni-cost" inputMode="decimal" value={newItem.cost} onChange={(e) => setNewItem({ ...newItem, cost: e.target.value })} autoFocus /></div>
                  <div>
                    <label htmlFor="ni-labor">Labor per unit</label>
                    <div className="row" style={{ flexWrap: "nowrap" }}>
                      <input id="ni-labor" inputMode="decimal" value={newItem.labor} onChange={(e) => setNewItem({ ...newItem, labor: e.target.value })} placeholder="0" />
                      <select aria-label="Labor is in" value={newItem.laborType} onChange={(e) => setNewItem({ ...newItem, laborType: e.target.value })} style={{ width: "auto" }}>
                        <option value="dollars">dollars ($)</option>
                        <option value="hours">hours</option>
                      </select>
                    </div>
                  </div>
                </div>
                <div>
                  <label htmlFor="ni-link">Store product link (optional)</label>
                  <input id="ni-link" type="url" value={newItem.link} onChange={(e) => setNewItem({ ...newItem, link: e.target.value })} placeholder="Home Depot, Lowe's or Menards page, for price refreshes later" />
                </div>
                <p className="note" style={{ margin: 0 }}>The category&apos;s markup is added to your cost to get the price on the estimate.</p>
                <div className="row">
                  <button type="button" className="btn" disabled={newItemBusy} onClick={() => void saveNewItem()}>{newItemBusy ? "Adding…" : "Add to database and estimate"}</button>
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
                  Add &ldquo;{search.trim()}&rdquo; to this estimate only
                </div>
                <div role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); openNewItem(search.trim()); }}
                  style={{ padding: "8px 10px", borderRadius: 6, cursor: "pointer" }}>
                  <strong>+ Add &ldquo;{search.trim()}&rdquo; to the pricing database</strong> <span className="note">(saved for future estimates)</span>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid2" style={{ alignItems: "start" }}>
        <div className="card stack">
          <label htmlFor="notes">Notes and terms (printed)</label>
          <textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={5} disabled={ro}
            style={{ width: "100%", padding: "10px 12px", font: "inherit", border: "1px solid var(--line)", borderRadius: 8 }} />
        </div>
        <div className="card">
          <table>
            <tbody>
              <tr><td>Materials</td><td style={numStyle}>{formatCents(totals.materials)}</td></tr>
              <tr><td>Labor{totals.hoursX10000 ? <span className="note"> ({formatHours(totals.hoursX10000)}{rateCents ? ` at ${formatCents(rateCents)}/hr` : ""})</span> : null}</td><td style={numStyle}>{formatCents(totals.labor)}</td></tr>
              <tr><td>Sales tax {taxBp ? `(${formatPercentBp(taxBp)} on materials)` : ""}</td><td style={numStyle}>{formatCents(totals.tax)}</td></tr>
              <tr><td><strong>Total</strong></td><td style={{ ...numStyle, fontSize: "1.2rem" }}><strong>{formatCents(totals.total)}</strong></td></tr>
            </tbody>
          </table>
          {totals.hasHoursWithoutRate ? <p className="error" style={{ marginTop: 12 }}>Some lines have labor hours. Enter a labor rate above so they&apos;re priced.</p> : null}
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn small secondary" onClick={() => setShowNumbers((s) => !s)}>{showNumbers ? "Hide" : "Show"} your numbers</button>
            {showNumbers ? (
              <table style={{ marginTop: 8 }}>
                <tbody>
                  <tr><td className="note">Material cost</td><td style={numStyle} className="note">{formatCents(totals.cost)}</td></tr>
                  <tr><td className="note">Markup earned</td><td style={numStyle} className="note">{formatCents(totals.markupEarned)}</td></tr>
                </tbody>
              </table>
            ) : null}
            <p className="note" style={{ margin: "6px 0 0", fontSize: ".8rem" }}>Your numbers never print.</p>
          </div>
        </div>
      </div>

      {canEdit ? (
        <div className="row">
          <form action={newInvoiceAction} ref={invoiceForm}>
            <input type="hidden" name="estimateId" value={estimate.id} />
            <button className="btn small" type="button" onClick={async () => { await save(); invoiceForm.current?.requestSubmit(); }}>Create invoice</button>
          </form>
          <form action={duplicateEstimateAction}>
            <input type="hidden" name="id" value={estimate.id} />
            <button className="btn small secondary" type="submit">Copy to a new estimate</button>
          </form>
          <form action={deleteEstimateAction}>
            <input type="hidden" name="id" value={estimate.id} />
            <ConfirmButton className="btn small danger" message={`Delete estimate #${estimate.number}? This can't be undone.`}>Delete estimate</ConfirmButton>
          </form>
        </div>
      ) : null}
    </>
  );
}
