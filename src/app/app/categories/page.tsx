import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listCategories } from "@/server/categories";
import { can } from "@/server/permissions";
import { CategoryRow, NewCategoryForm } from "./category-forms";

export default async function CategoriesPage() {
  const { ctx } = await requireContext();
  const cats = await listCategories(await getDb(), ctx);
  const edit = can(ctx.role, "data.edit");
  const mains = cats.filter((c) => c.depth === 0).map((c) => ({ id: c.id, name: c.name }));
  return (
    <>
      <h1>Categories</h1>
      <div className="card">
        <p className="note" style={{ marginTop: 0 }}>
          Items are listed in this order on the price list and in estimate searches. Lower order numbers come first; ties go alphabetically.
          A sub-category with its markup left blank uses its main category&apos;s markup. An item&apos;s own markup override beats both.
        </p>
        {cats.length ? (
          <table>
            <thead><tr><th>Name</th><th>Inside</th><th>Markup %</th><th>Order</th>{edit ? <th></th> : null}</tr></thead>
            <tbody>
              {cats.map((c) => (
                <CategoryRow
                  key={c.id}
                  id={c.id}
                  name={c.name}
                  depth={c.depth}
                  parentId={c.parentId}
                  markup={c.inheritMarkup ? "" : String(c.ownMarkupBp / 100)}
                  effectiveMarkup={String(c.markupBp / 100)}
                  position={String(c.position)}
                  mains={mains.filter((m) => m.id !== c.id)}
                  hasChildren={cats.some((x) => x.parentId === c.id)}
                  canEdit={edit}
                />
              ))}
            </tbody>
          </table>
        ) : <p>No categories yet.</p>}
      </div>
      {edit ? <NewCategoryForm mains={mains} /> : null}
    </>
  );
}
