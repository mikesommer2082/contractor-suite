"use client";

// "Search in" and "Sort by" pickers for item search boxes. The choice is remembered
// in this browser, so every item search works the same way.

import { useMemo, useSyncExternalStore } from "react";
import { asSearchField, asSortField, SEARCH_FIELDS, SEARCH_FIELD_LABEL, SORT_FIELDS, SORT_FIELD_LABEL, type SearchField, type SortField } from "@/lib/item-search";

const KEY = "bw-item-search";
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { current = null; fn(); } };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(fn); window.removeEventListener("storage", onStorage); };
}
// Kept in memory too, so the choice works even where the browser won't save it.
let current: string | null = null;
const read = () => { if (current !== null) return current; try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };

export function useItemSearchPrefs() {
  const raw = useSyncExternalStore(subscribe, read, () => "");
  const { field, sort } = useMemo(() => {
    try { const v = JSON.parse(raw || "{}"); return { field: asSearchField(v.field), sort: asSortField(v.sort) }; }
    catch { return { field: "all" as SearchField, sort: "name" as SortField }; }
  }, [raw]);
  const save = (f: SearchField, s: SortField) => {
    current = JSON.stringify({ field: f, sort: s });
    try { localStorage.setItem(KEY, current); } catch { /* private mode */ }
    listeners.forEach((l) => l());
  };
  return { field, sort, setField: (f: SearchField) => save(f, sort), setSort: (s: SortField) => save(field, s) };
}

export function ItemSearchOptions({ field, sort, setField, setSort, idPrefix }: ReturnType<typeof useItemSearchPrefs> & { idPrefix: string }) {
  const small = { width: "auto", padding: "4px 6px", fontSize: ".85rem" } as const;
  return (
    <span className="row" style={{ gap: 6, flexWrap: "nowrap", fontSize: ".85rem" }}>
      <label htmlFor={`${idPrefix}-in`} className="note" style={{ margin: 0 }}>Search in</label>
      <select id={`${idPrefix}-in`} value={field} onChange={(e) => setField(asSearchField(e.target.value))} style={small}>
        {SEARCH_FIELDS.map((f) => <option key={f} value={f}>{SEARCH_FIELD_LABEL[f]}</option>)}
      </select>
      <label htmlFor={`${idPrefix}-sort`} className="note" style={{ margin: 0 }}>Sort by</label>
      <select id={`${idPrefix}-sort`} value={sort} onChange={(e) => setSort(asSortField(e.target.value))} style={small}>
        {SORT_FIELDS.map((f) => <option key={f} value={f}>{SORT_FIELD_LABEL[f]}</option>)}
      </select>
    </span>
  );
}
