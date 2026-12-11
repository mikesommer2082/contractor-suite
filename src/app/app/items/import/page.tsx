import { redirect } from "next/navigation";
import { requireContext } from "@/server/session";
import { can } from "@/server/permissions";
import { ImportForm } from "./import-form";

export default async function ImportPage() {
  const { ctx } = await requireContext();
  if (!can(ctx.role, "data.edit")) redirect("/app/items");
  return (
    <>
      <h1>Import items</h1>
      <div className="card stack">
        <p>Upload a CSV spreadsheet. The first row must name the columns. Items with a name already in your database are updated; others are added.</p>
        <p className="note">
          Columns understood: name, unit, category, category markup %, markup override %, labor (dollars), labor hours, cost source (lowest, homedepot, lowes, menards, manual),
          manual cost, Home Depot URL, Lowe&apos;s URL, Menards URL, notes. Only name is required. The Export CSV file from this site can be edited and imported back.
        </p>
      </div>
      <ImportForm />
    </>
  );
}
