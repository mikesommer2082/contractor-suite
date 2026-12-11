import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listCategories } from "@/server/categories";
import { can } from "@/server/permissions";
import { ItemForm } from "../item-form";

export default async function NewItemPage() {
  const { ctx } = await requireContext();
  if (!can(ctx.role, "data.edit")) redirect("/app/items");
  const cats = await listCategories(await getDb(), ctx);
  return (
    <>
      <h1>Add item</h1>
      <ItemForm
        canEdit
        categories={cats}
        item={{ id: null, name: "", unit: "ea", categoryId: null, markupOverride: "", labor: "", laborType: "dollars", costSource: "lowest", manualCost: "", notes: "", links: { homedepot: "", lowes: "", menards: "" } }}
      />
    </>
  );
}
