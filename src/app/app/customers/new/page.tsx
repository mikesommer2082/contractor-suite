import { requireContext } from "@/server/session";
import { can } from "@/server/permissions";
import { CustomerForm } from "../customer-form";

export default async function NewCustomerPage() {
  const { ctx } = await requireContext();
  return (
    <>
      <h1>Add customer</h1>
      <CustomerForm canEdit={can(ctx.role, "data.edit")} customer={{ id: null, name: "", phone: "", cellPhone: "", email: "", address: "", notes: "" }} />
    </>
  );
}
