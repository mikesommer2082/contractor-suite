import type { Role } from "@/db/schema";

// Who is acting and for which company. Every company-owned query takes this,
// and the company id comes only from the signed-in session, never from a form.
export type TenantContext = {
  userId: number;
  companyId: number;
  role: Role;
  // True when the subscription isn't active: everything can be viewed, nothing changed.
  locked?: boolean;
};
