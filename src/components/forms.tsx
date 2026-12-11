"use client";

import { useFormStatus } from "react-dom";
import type { FormState } from "@/server/form";

export function SubmitButton({ children, className = "btn", pendingText }: { children: React.ReactNode; className?: string; pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending}>
      {pending ? pendingText ?? "Working…" : children}
    </button>
  );
}

export function FormMessage({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p className="error" role="alert">{state.error}</p>;
  if (state?.ok) return <p className="ok" role="status">{state.ok}</p>;
  return null;
}

export function Field({ label, name, type = "text", defaultValue, autoComplete, required = true, hint }: {
  label: string; name: string; type?: string; defaultValue?: string; autoComplete?: string; required?: boolean; hint?: string;
}) {
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <input id={name} name={name} type={type} defaultValue={defaultValue} autoComplete={autoComplete} required={required} />
      {hint ? <p className="note" style={{ margin: "4px 0 0" }}>{hint}</p> : null}
    </div>
  );
}
