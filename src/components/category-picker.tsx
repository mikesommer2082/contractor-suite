"use client";

import { useState } from "react";
import { createCategoryInlineAction } from "@/app/app/pricing-actions";
import { formatPercentBp } from "@/lib/money";

export type PickerCategory = { id: number; name: string; parentId: number | null; markupBp: number };

// Category and sub-category dropdowns for a form, with "+ New…" choices that add
// a category on the spot. Submits the chosen id under `name`.
export function CategoryPicker({ categories, defaultId, disabled, name = "categoryId" }: {
  categories: PickerCategory[]; defaultId: string; disabled?: boolean; name?: string;
}) {
  const [cats, setCats] = useState(categories);
  const start = cats.find((c) => String(c.id) === defaultId);
  const [mainId, setMainId] = useState(start ? String(start.parentId ?? start.id) : "");
  const [subId, setSubId] = useState(start?.parentId ? String(start.id) : "");
  const [adding, setAdding] = useState<null | "main" | "sub">(null);
  const [newName, setNewName] = useState("");
  const [newMarkup, setNewMarkup] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const mains = cats.filter((c) => c.parentId === null);
  const subs = cats.filter((c) => mainId && c.parentId === Number(mainId));
  const main = mains.find((m) => String(m.id) === mainId);

  async function add() {
    setBusy(true);
    setError("");
    const r = await createCategoryInlineAction({ name: newName, markup: newMarkup, parentId: adding === "sub" ? Number(mainId) : null });
    setBusy(false);
    if (r.error || !r.category) { setError(r.error ?? "Couldn't add it."); return; }
    const c = r.category;
    setCats((cs) => [...cs, c]);
    if (adding === "sub") setSubId(String(c.id));
    else { setMainId(String(c.id)); setSubId(""); }
    setAdding(null);
    setNewName("");
    setNewMarkup("");
  }

  return (
    <div className="stack" style={{ marginTop: 0 }}>
      <input type="hidden" name={name} value={subId || mainId} />
      <div>
        <label htmlFor="categoryId">Category</label>
        <select id="categoryId" value={adding === "main" ? "+new" : mainId} disabled={disabled}
          onChange={(e) => {
            if (e.target.value === "+new") { setAdding("main"); setError(""); return; }
            setAdding(null); setMainId(e.target.value); setSubId("");
          }}>
          <option value="">No category</option>
          {mains.map((c) => <option key={c.id} value={c.id}>{c.name} ({formatPercentBp(c.markupBp)})</option>)}
          <option value="+new">+ New category…</option>
        </select>
      </div>
      {mainId && adding !== "main" ? (
        <div>
          <label htmlFor="subCategoryId">Sub-category</label>
          <select id="subCategoryId" value={adding === "sub" ? "+new" : subId} disabled={disabled}
            onChange={(e) => {
              if (e.target.value === "+new") { setAdding("sub"); setError(""); return; }
              setAdding(null); setSubId(e.target.value);
            }}>
            <option value="">None (just {main?.name})</option>
            {subs.map((c) => <option key={c.id} value={c.id}>{c.name} ({formatPercentBp(c.markupBp)})</option>)}
            <option value="+new">+ New sub-category…</option>
          </select>
        </div>
      ) : null}
      {adding ? (
        <div className="card stack" style={{ background: "var(--soft)", padding: 12, marginBottom: 0 }}>
          <strong>{adding === "sub" ? `New sub-category of ${main?.name}` : "New category"}</strong>
          {error ? <p className="error" role="alert">{error}</p> : null}
          <div className="grid2">
            <div>
              <label htmlFor="newCatName">Name</label>
              <input id="newCatName" value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} />
            </div>
            <div>
              <label htmlFor="newCatMarkup">Markup %</label>
              <input id="newCatMarkup" value={newMarkup} onChange={(e) => setNewMarkup(e.target.value)} inputMode="decimal"
                placeholder={adding === "sub" ? `Blank = ${formatPercentBp(main?.markupBp ?? 0)} from ${main?.name}` : "e.g. 25"}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} />
            </div>
          </div>
          <div className="row">
            <button type="button" className="btn small" disabled={busy || !newName.trim()} onClick={() => void add()}>{busy ? "Adding…" : "Add"}</button>
            <button type="button" className="btn small secondary" onClick={() => { setAdding(null); setError(""); }}>Cancel</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
