import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listItems } from "@/server/items";
import { can } from "@/server/permissions";
import { AssemblyEditor } from "../assembly-editor";
import { toPickItem } from "../pick-item";

export default async function NewAssemblyPage() {
  const { ctx } = await requireContext();
  if (!can(ctx.role, "data.edit")) redirect("/app/assemblies");
  const items = await listItems(await getDb(), ctx);
  return (
    <AssemblyEditor
      canEdit
      items={items.map(toPickItem)}
      assembly={{ id: null, name: "", unit: "ea", labor: "", laborType: "dollars", notes: "", components: [] }}
    />
  );
}
