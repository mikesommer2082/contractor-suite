import { UserError } from "./errors";

export type FormState = { error?: string; ok?: string; values?: Record<string, string> };

export function field(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v : "";
}

// Turns a thrown UserError into a message for the form; anything else is logged
// and shown as a generic error.
export function errorState(err: unknown, values?: Record<string, string>): FormState {
  if (err instanceof UserError) return { error: err.message, values };
  console.error(err);
  return { error: "Something went wrong. Please try again.", values };
}
