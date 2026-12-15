import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listCategories } from "@/server/categories";
import { shownRetailers } from "@/server/stores";
import { can } from "@/server/permissions";
import Link from "next/link";
import { ItemForm } from "../item-form";
import { getItem } from "@/server/items";
import { formatCents } from "@/lib/money";

export default async function NewItemPage({ searchParams }: { searchParams: Promise<{ added?: string; cat?: string; unit?: string }> }) {
  const { ctx } = await requireContext();
  if (!can(ctx, "data.edit")) redirect("/app/items");
  const sp = await searchParams;
  const db = await getDb();
  const [cats, stores] = await Promise.all([listCategories(db, ctx), shownRetailers(db, ctx)]);
  const added = sp.added ? await getItem(db, ctx, Number(sp.added)).catch(() => null) : null;
  const catId = cats.some((c) => String(c.id) === sp.cat) ? Number(sp.cat) : null;
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Add item</h1>
        <Link className="btn secondary" href="/app/items">Done, back to price list</Link>
      </div>
      {added ? (
        <p className="ok" role="status">
          Added <Link href={`/app/items/${added.id}`}>{added.name}</Link>
          {added.priced.totalCents !== null ? ` (${formatCents(added.priced.totalCents)} per ${added.unit})` : ""}. Add the next one below.
        </p>
      ) : null}
      <ItemForm
        stores={stores}
        key={sp.added ?? "first"}
        canEdit
        categories={cats.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId, markupBp: c.markupBp }))}
        item={{ id: null, name: "", unit: (sp.unit ?? "ea").slice(0, 30), categoryId: catId, markupOverride: "", labor: "", laborType: "hours", costSource: "lowest", manualCost: "", notes: "", manufacturer: "", modelNumber: "", links: { homedepot: "", lowes: "", menards: "" }, packs: { homedepot: "", lowes: "", menards: "" }, skus: { homedepot: "", lowes: "", menards: "" } }}
      />
    </>
  );
}
