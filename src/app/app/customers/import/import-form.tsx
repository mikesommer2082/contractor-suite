"use client";

import { useActionState } from "react";
import { importCustomersAction } from "../../estimate-actions";
import { FormMessage, SubmitButton } from "@/components/forms";

export function CustomerImportForm() {
  const [state, action] = useActionState(importCustomersAction, {});
  return (
    <form action={action} className="card stack">
      <FormMessage state={state} />
      {state.errors?.length ? (
        <ul className="note">{state.errors.map((e) => <li key={e}>{e}</li>)}</ul>
      ) : null}
      <div>
        <label htmlFor="file">CSV file</label>
        <input id="file" name="file" type="file" accept=".csv,text/csv" required />
      </div>
      <SubmitButton pendingText="Importing…">Import</SubmitButton>
    </form>
  );
}
