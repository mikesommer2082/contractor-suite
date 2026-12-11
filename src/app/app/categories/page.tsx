import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listCategories } from "@/server/categories";
import { can } from "@/server/permissions";
import { CategoryRow, NewCategoryForm } from "./category-forms";

export default async function CategoriesPage() {
  const { ctx } = await requireContext();
  const cats = await listCategories(await getDb(), ctx);
  const edit = can(ctx.role, "data.edit");
  return (
    <>
      <h1>Categories</h1>
      <div className="card">
        <p className="note" style={{ marginTop: 0 }}>Each category&apos;s markup applies to its items unless an item has its own override.</p>
        {cats.length ? (
          <table>
            <thead><tr><th>Name</th><th>Markup %</th>{edit ? <th></th> : null}</tr></thead>
            <tbody>{cats.map((c) => <CategoryRow key={c.id} id={c.id} name={c.name} markup={String(c.markupBp / 100)} canEdit={edit} />)}</tbody>
          </table>
        ) : <p>No categories yet.</p>}
      </div>
      {edit ? <NewCategoryForm /> : null}
    </>
  );
}
