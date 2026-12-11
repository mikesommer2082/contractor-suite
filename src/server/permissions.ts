import type { Role } from "@/db/schema";
import { ForbiddenError } from "./errors";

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

export function can(role: Role, action: Action): boolean {
  return (ALLOWED[action] as readonly Role[]).includes(role);
}

export function assertCan(role: Role, action: Action) {
  if (!can(role, action)) throw new ForbiddenError();
}
