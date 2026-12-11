import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { getStoreSettings } from "@/server/stores";
import { lookupsThisMonth } from "@/server/refresh";
import { can } from "@/server/permissions";
import { StoresForm } from "./stores-form";

export default async function StoresPage() {
  const { ctx } = await requireContext();
  const db = await getDb();
  const settings = await getStoreSettings(db, ctx);
  const used = await lookupsThisMonth(db, ctx.companyId);
  return (
    <>
      <h1>Stores</h1>
      <StoresForm
        stores={settings.stores}
        zip={settings.zip ?? ""}
        limit={settings.monthlyLookupLimit}
        used={used}
        canEdit={can(ctx.role, "company.edit")}
        canSetLimit={can(ctx.role, "billing.manage")}
      />
    </>
  );
}
