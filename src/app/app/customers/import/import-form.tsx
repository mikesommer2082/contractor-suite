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
        <label htmlFor="file">CSV or Excel (.xlsx) file</label>
        <input id="file" name="file" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required />
      </div>
      <SubmitButton pendingText="Importing…">Import</SubmitButton>
    </form>
  );
}
