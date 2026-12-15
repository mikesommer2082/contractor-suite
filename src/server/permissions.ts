import type { Role } from "@/db/schema";
import { ForbiddenError, UserError } from "./errors";
import { BRAND } from "@/lib/brand";

// What each role may do. Owners manage billing and users; estimators edit
// pricing and estimates; viewers can only look.
const ALLOWED = {
  "company.edit": ["owner"],
  "team.manage": ["owner"],
  "billing.manage": ["owner"],
  "data.edit": ["owner", "estimator"],
  "data.view": ["owner", "estimator", "viewer"],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof ALLOWED;

// Actions that stop while a company's subscription isn't active (read-only mode).
// Team and billing stay open so an owner can fix things.
const PAID: readonly Action[] = ["data.edit", "company.edit"];

export class ReadOnlyError extends UserError {
  constructor() {
    super(`${BRAND.name} is read-only right now because the subscription isn't active. An owner can fix this under Billing.`);
  }
}

type Who = Role | { role: Role; locked?: boolean };

export function can(who: Who, action: Action): boolean {
  const role = typeof who === "string" ? who : who.role;
  if (typeof who !== "string" && who.locked && PAID.includes(action)) return false;
  return (ALLOWED[action] as readonly Role[]).includes(role);
}

export function assertCan(who: Who, action: Action) {
  const role = typeof who === "string" ? who : who.role;
  if (!(ALLOWED[action] as readonly Role[]).includes(role)) throw new ForbiddenError();
  if (typeof who !== "string" && who.locked && PAID.includes(action)) throw new ReadOnlyError();
}
