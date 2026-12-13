import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { assemblies, assemblyItems, items } from "@/db/schema";
import type { TenantContext } from "./context";
import { assertCan } from "./permissions";
import { NotFoundError, UserError } from "./errors";
import { listItems, type ItemView } from "./items";
import { priceAssembly, type AssemblyComponentView, type AssemblyPrice } from "@/lib/assembly";

export type { AssemblyComponentView, AssemblyPrice };

// Assemblies: saved groups of items with quantities, priced live from the items.
// Every query is filtered by ctx.companyId.

export type AssemblyInput = {
  name: string;
  unit: string;
  laborCents: number;
  laborHoursX10000: number | null;
  notes: string;
  components: { itemId: number; qtyX1000: number }[];
};

export type AssemblyView = {
  id: number;
  name: string;
  unit: string;
  laborCents: number;
  laborHoursX10000: number | null;
  notes: string | null;
  components: AssemblyComponentView[];
  price: AssemblyPrice;
};

const MAX_COMPONENTS = 200;
const BIG = 100_000_000;

function clean(input: AssemblyInput) {
  const name = input.name.trim();
  if (!name) throw new UserError("Enter a name for the assembly.");
  if (input.components.length > MAX_COMPONENTS) throw new UserError(`An assembly can have up to ${MAX_COMPONENTS} items.`);
  const nums = [input.laborCents, input.laborHoursX10000 ?? 0, ...input.components.flatMap((c) => [c.itemId, c.qtyX1000])];
  if (!nums.every((n) => Number.isInteger(n) && n >= 0 && n <= BIG)) throw new UserError("A quantity or labor amount is not a valid number.");
  for (const c of input.components) if (c.qtyX1000 <= 0) throw new UserError("Every item in the assembly needs a quantity above 0.");
  const hours = input.laborHoursX10000;
  return {
    values: {
      name: name.slice(0, 200),
      unit: (input.unit.trim() || "ea").slice(0, 30),
      laborCents: hours === null ? input.laborCents : 0,
      laborHoursX10000: hours,
      notes: input.notes.trim().slice(0, 1000) || null,
    },
    components: input.components,
  };
}

async function checkItems(db: Db, ctx: TenantContext, ids: number[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  const found = await db.select({ id: items.id }).from(items).where(and(eq(items.companyId, ctx.companyId), inArray(items.id, unique)));
  if (found.length !== unique.length) throw new UserError("One of the items is no longer in your pricing database. Remove it and try again.");
}

async function writeComponents(db: Db, ctx: TenantContext, assemblyId: number, components: AssemblyInput["components"]) {
  await db.delete(assemblyItems).where(and(eq(assemblyItems.assemblyId, assemblyId), eq(assemblyItems.companyId, ctx.companyId)));
  if (components.length) {
    await db.insert(assemblyItems).values(components.map((c, position) => ({ companyId: ctx.companyId, assemblyId, itemId: c.itemId, qtyX1000: c.qtyX1000, position })));
  }
}

export async function createAssembly(db: Db, ctx: TenantContext, input: AssemblyInput): Promise<number> {
  assertCan(ctx.role, "data.edit");
  const { values, components } = clean(input);
  await checkItems(db, ctx, components.map((c) => c.itemId));
  return db.transaction(async (tx) => {
    const [r] = await tx.insert(assemblies).values({ ...values, companyId: ctx.companyId }).$returningId();
    await writeComponents(tx as unknown as Db, ctx, r.id, components);
    return r.id;
  });
}

export async function updateAssembly(db: Db, ctx: TenantContext, id: number, input: AssemblyInput) {
  assertCan(ctx.role, "data.edit");
  const { values, components } = clean(input);
  await checkItems(db, ctx, components.map((c) => c.itemId));
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ id: assemblies.id }).from(assemblies).where(and(eq(assemblies.id, id), eq(assemblies.companyId, ctx.companyId)));
    if (!found) throw new NotFoundError("Assembly not found.");
    await tx.update(assemblies).set(values).where(and(eq(assemblies.id, id), eq(assemblies.companyId, ctx.companyId)));
    await writeComponents(tx as unknown as Db, ctx, id, components);
  });
}

export async function deleteAssembly(db: Db, ctx: TenantContext, id: number) {
  assertCan(ctx.role, "data.edit");
  const res = await db.delete(assemblies).where(and(eq(assemblies.id, id), eq(assemblies.companyId, ctx.companyId)));
  if (res[0].affectedRows === 0) throw new NotFoundError("Assembly not found.");
}

export async function duplicateAssembly(db: Db, ctx: TenantContext, id: number): Promise<number> {
  const a = await getAssembly(db, ctx, id);
  return createAssembly(db, ctx, {
    name: `${a.name} (copy)`, unit: a.unit, laborCents: a.laborCents, laborHoursX10000: a.laborHoursX10000, notes: a.notes ?? "",
    components: a.components.map((c) => ({ itemId: c.itemId, qtyX1000: c.qtyX1000 })),
  });
}

// Pass the item list when the caller already has it, to avoid loading it twice.
export async function listAssemblies(db: Db, ctx: TenantContext, opts: { ids?: number[]; itemList?: ItemView[] } = {}): Promise<AssemblyView[]> {
  assertCan(ctx.role, "data.view");
  const where = [eq(assemblies.companyId, ctx.companyId)];
  if (opts.ids) {
    if (!opts.ids.length) return [];
    where.push(inArray(assemblies.id, opts.ids));
  }
  const rows = await db.select().from(assemblies).where(and(...where)).orderBy(asc(assemblies.name));
  if (!rows.length) return [];
  const comps = await db
    .select()
    .from(assemblyItems)
    .where(and(eq(assemblyItems.companyId, ctx.companyId), inArray(assemblyItems.assemblyId, rows.map((r) => r.id))))
    .orderBy(asc(assemblyItems.position));
  const itemList = opts.itemList ?? (await listItems(db, ctx, { ids: [...new Set(comps.map((c) => c.itemId))] }));
  const itemById = new Map(itemList.map((i) => [i.id, i]));
  return rows.map((a) => {
    const components: AssemblyComponentView[] = comps
      .filter((c) => c.assemblyId === a.id && itemById.has(c.itemId))
      .map((c) => {
        const it = itemById.get(c.itemId)!;
        return {
          itemId: it.id, name: it.name, unit: it.unit, qtyX1000: c.qtyX1000,
          sellCents: it.priced.sellCents, costCents: it.priced.costCents,
          laborCents: it.priced.laborHoursX10000 === null ? it.priced.laborCents : 0, laborHoursX10000: it.priced.laborHoursX10000,
        };
      });
    return { id: a.id, name: a.name, unit: a.unit, laborCents: a.laborCents, laborHoursX10000: a.laborHoursX10000, notes: a.notes, components, price: priceAssembly(a, components) };
  });
}

export async function getAssembly(db: Db, ctx: TenantContext, id: number): Promise<AssemblyView> {
  const [a] = await listAssemblies(db, ctx, { ids: [id] });
  if (!a) throw new NotFoundError("Assembly not found.");
  return a;
}
