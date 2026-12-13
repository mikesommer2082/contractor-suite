import { hoursInput } from "@/lib/money";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listItems } from "@/server/items";
import { listAssemblies } from "@/server/assemblies";
import { can } from "@/server/permissions";
import { formatQty } from "@/lib/estimate";
import { AssemblyEditor } from "../assembly-editor";
import { toPickItem } from "../pick-item";

export default async function AssemblyPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireContext();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const db = await getDb();
  const items = await listItems(db, ctx);
  const [a] = await listAssemblies(db, ctx, { ids: [id], itemList: items });
  if (!a) notFound();
  return (
    <AssemblyEditor
      key={a.id}
      canEdit={can(ctx.role, "data.edit")}
      items={items.map(toPickItem)}
      assembly={{
        id: a.id, name: a.name, unit: a.unit, notes: a.notes ?? "",
        labor: a.laborHoursX10000 !== null ? hoursInput(a.laborHoursX10000) : a.laborCents ? (a.laborCents / 100).toFixed(2) : "",
        laborType: a.laborHoursX10000 === null && a.laborCents ? "dollars" : "hours",
        components: a.components.map((c) => ({ itemId: c.itemId, qty: formatQty(c.qtyX1000) })),
      }}
    />
  );
}
