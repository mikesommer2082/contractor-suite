"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { errorState, field, type FormState } from "@/server/form";
import { createItem, deleteItem, moveItemsToCategory, updateItem, type ItemInput } from "@/server/items";
import { createCategory, deleteCategory, listCategories, updateCategory } from "@/server/categories";
import { saveStoreSettings, setMonthlyLookupLimit } from "@/server/stores";
import { planRefresh, startRefresh, type RefreshPlan } from "@/server/refresh";
import { importCsv, type ImportResult } from "@/server/import-export";
import { apifyConfigured, realApify } from "@/server/apify";
import { appUrl } from "@/server/mail";
import { parseDollars, parseHours, parsePackQty, parsePercent } from "@/lib/money";
import { RETAILER_LABEL } from "@/lib/retailers";
import { RETAILERS, type Retailer } from "@/db/schema";
import { UserError } from "@/server/errors";

function money(form: FormData, name: string, label: string) {
  try {
    return parseDollars(field(form, name));
  } catch {
    throw new UserError(`${label} must be a dollar amount.`);
  }
}

function percent(form: FormData, name: string, label: string) {
  try {
    return parsePercent(field(form, name));
  } catch {
    throw new UserError(`${label} must be a percentage like 25 or 12.5.`);
  }
}

function packQty(form: FormData, name: string, store: string) {
  try {
    return parsePackQty(field(form, name));
  } catch (e) {
    throw new UserError(`${store} units per package: ${e instanceof Error ? e.message : "enter a number like 100"}`);
  }
}

function labor(form: FormData): { laborCents: number; laborHoursX10000: number | null } {
  if (field(form, "laborType") !== "hours") return { laborCents: money(form, "labor", "Labor") ?? 0, laborHoursX10000: null };
  try {
    // Blank means no labor.
    return { laborCents: 0, laborHoursX10000: parseHours(field(form, "labor")) };
  } catch {
    throw new UserError("Labor hours must be a number like 0.25 or 1.0625 (up to 4 decimal places).");
  }
}

function itemInput(form: FormData): ItemInput {
  const cat = field(form, "categoryId");
  return {
    name: field(form, "name"),
    unit: field(form, "unit"),
    categoryId: cat ? Number(cat) : null,
    markupBpOverride: percent(form, "markupOverride", "Markup override"),
    ...labor(form),
    costSource: field(form, "costSource"),
    manualCostCents: money(form, "manualCost", "Manual cost"),
    notes: field(form, "notes"),
    manufacturer: form.has("manufacturer") ? field(form, "manufacturer") : undefined,
    modelNumber: form.has("modelNumber") ? field(form, "modelNumber") : undefined,
    links: Object.fromEntries(RETAILERS.map((r) => [r, field(form, `link_${r}`)])) as Record<Retailer, string>,
    packs: Object.fromEntries(RETAILERS.map((r) => [r, packQty(form, `pack_${r}`, RETAILER_LABEL[r])])),
    skus: Object.fromEntries(RETAILERS.map((r) => [r, field(form, `sku_${r}`)])),
  };
}

function formValues(form: FormData) {
  const v: Record<string, string> = {};
  for (const [k, val] of form.entries()) if (typeof val === "string" && !k.startsWith("$")) v[k] = val;
  return v;
}

export async function saveItemAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  const id = Number(field(form, "id")) || null;
  let newId: number | null = null;
  try {
    const input = itemInput(form);
    if (id) await updateItem(await getDb(), ctx, id, input);
    else newId = await createItem(await getDb(), ctx, input);
  } catch (err) {
    return errorState(err, formValues(form));
  }
  revalidatePath("/app/items");
  // After adding, go straight to a fresh form for the next item, keeping category and unit.
  if (newId) {
    const next = new URLSearchParams({ added: String(newId) });
    const cat = field(form, "categoryId");
    const unit = field(form, "unit").trim();
    if (cat) next.set("cat", cat);
    if (unit) next.set("unit", unit);
    redirect(`/app/items/new?${next}`);
  }
  return { ok: "Saved." };
}

export async function deleteItemAction(form: FormData) {
  const { ctx } = await requireContext();
  await deleteItem(await getDb(), ctx, Number(field(form, "id")));
  revalidatePath("/app/items");
  redirect("/app/items");
}

export async function moveItemsAction(ids: number[], categoryId: number | null): Promise<FormState> {
  const { ctx } = await requireContext();
  try {
    await moveItemsToCategory(await getDb(), ctx, ids, categoryId);
  } catch (err) {
    return errorState(err);
  }
  revalidatePath("/app/items");
  return { ok: `Moved ${ids.length} item${ids.length === 1 ? "" : "s"}.` };
}

export async function planRefreshAction(ids: number[] | "all"): Promise<RefreshPlan | { error: string }> {
  const { ctx } = await requireContext();
  try {
    return await planRefresh(await getDb(), ctx, ids);
  } catch (err) {
    return { error: errorState(err).error! };
  }
}

export async function startRefreshAction(ids: number[] | "all"): Promise<{ error: string } | undefined> {
  const { ctx } = await requireContext();
  if (!apifyConfigured()) return { error: "Price lookups aren't switched on for the site yet (the Apify key is missing)." };
  let jobId: number;
  try {
    const secret = process.env.CRON_SECRET;
    const webhook = secret ? appUrl(`/api/apify/webhook?key=${encodeURIComponent(secret)}`) : undefined;
    jobId = await startRefresh(await getDb(), ctx, realApify(), ids, webhook);
  } catch (err) {
    return { error: errorState(err).error! };
  }
  redirect(`/app/refresh/${jobId}`);
}

export async function saveCategoryAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  const id = Number(field(form, "id")) || null;
  try {
    const order = field(form, "position").trim();
    if (order && !/^-?\d+$/.test(order)) throw new UserError("Order must be a whole number like 1, 2, 3.");
    const input = {
      name: field(form, "name"),
      markupBp: percent(form, "markup", "Markup"),
      parentId: Number(field(form, "parentId")) || null,
      position: order ? Number(order) : 0,
    };
    if (id) await updateCategory(await getDb(), ctx, id, input);
    else await createCategory(await getDb(), ctx, input);
  } catch (err) {
    const e = errorState(err, formValues(form));
    if (String(err).includes("Duplicate")) return { error: "You already have a category with that name.", values: e.values };
    return e;
  }
  revalidatePath("/app/categories");
  revalidatePath("/app/items");
  return { ok: id ? "Saved." : "Category added." };
}

export async function deleteCategoryAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  try {
    await deleteCategory(await getDb(), ctx, Number(field(form, "id")));
  } catch (err) {
    return errorState(err);
  }
  revalidatePath("/app/categories");
  revalidatePath("/app/items");
  return { ok: "Deleted." };
}

export async function saveStoresAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  try {
    await saveStoreSettings(await getDb(), ctx, {
      zip: field(form, "zip"),
      stores: RETAILERS.map((retailer) => ({
        retailer,
        storeNumber: field(form, `${retailer}_number`),
        storeName: field(form, `${retailer}_name`),
        enabled: form.get(`${retailer}_enabled`) === "on",
      })),
    });
    const limit = field(form, "monthlyLimit");
    if (limit && ctx.role === "owner") await setMonthlyLookupLimit(await getDb(), ctx, Number(limit.replace(/,/g, "")));
  } catch (err) {
    return errorState(err, formValues(form));
  }
  revalidatePath("/app/stores");
  return { ok: "Store choices saved." };
}

export async function importAction(_: (FormState & { result?: ImportResult }) | undefined, form: FormData): Promise<FormState & { result?: ImportResult }> {
  const { ctx } = await requireContext();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file to import." };
  if (file.size > 2_000_000) return { error: "That file is too big. Split it into files under 2 MB." };
  try {
    const result = await importCsv(await getDb(), ctx, await file.text());
    revalidatePath("/app/items");
    return { ok: `Added ${result.created}, updated ${result.updated}, new categories ${result.categoriesCreated}.`, result };
  } catch (err) {
    return errorState(err);
  }
}

// ---------- Item manager: save many rows at once ----------

export type ManagerRow = {
  key: string;
  id: number | null;
  name: string; unit: string; categoryId: string; costSource: string; manualCost: string; markupOverride: string;
  labor: string; laborType: string; notes: string; manufacturer: string; modelNumber: string; homedepot: string; lowes: string; menards: string;
  pack_homedepot: string; pack_lowes: string; pack_menards: string;
  sku_homedepot: string; sku_lowes: string; sku_menards: string;
};

export async function saveManagerRowsAction(rows: ManagerRow[]): Promise<{ key: string; id?: number; error?: string }[]> {
  const { ctx } = await requireContext();
  const db = await getDb();
  const out: { key: string; id?: number; error?: string }[] = [];
  for (const r of rows.slice(0, 500)) {
    const form = new FormData();
    for (const [k, v] of Object.entries(r)) if (typeof v === "string") form.set(k, v);
    for (const ret of RETAILERS) form.set(`link_${ret}`, r[ret]);
    try {
      const input = itemInput(form);
      if (r.id) {
        await updateItem(db, ctx, r.id, input);
        out.push({ key: r.key, id: r.id });
      } else {
        out.push({ key: r.key, id: await createItem(db, ctx, input) });
      }
    } catch (err) {
      out.push({ key: r.key, error: errorState(err).error });
    }
  }
  revalidatePath("/app/items");
  return out;
}

export async function deleteItemsAction(ids: number[]): Promise<FormState> {
  const { ctx } = await requireContext();
  const db = await getDb();
  try {
    for (const id of ids.slice(0, 1000)) await deleteItem(db, ctx, id);
  } catch (err) {
    return errorState(err);
  }
  revalidatePath("/app/items");
  return { ok: `Deleted ${ids.length} item${ids.length === 1 ? "" : "s"}.` };
}

// Adds a category or sub-category from a dropdown's "+ New…" choice.
export async function createCategoryInlineAction(input: { name: string; markup: string; parentId: number | null }): Promise<{
  error?: string; category?: { id: number; name: string; parentId: number | null; markupBp: number };
}> {
  const { ctx } = await requireContext();
  try {
    let markupBp: number | null;
    try { markupBp = parsePercent(input.markup); } catch { throw new UserError("Markup must be a percentage like 25."); }
    const db = await getDb();
    const id = await createCategory(db, ctx, { name: input.name, markupBp, parentId: input.parentId });
    const c = (await listCategories(db, ctx)).find((x) => x.id === id)!;
    revalidatePath("/app/categories");
    return { category: { id: c.id, name: c.name, parentId: c.parentId, markupBp: c.markupBp } };
  } catch (err) {
    return { error: errorState(err).error };
  }
}
