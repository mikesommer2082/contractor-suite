"use client";

import Link from "next/link";
import { useActionState } from "react";
import { importAction } from "../../pricing-actions";
import { FormMessage, SubmitButton } from "@/components/forms";

export function ImportForm() {
  const [state, action] = useActionState(importAction, {});
  return (
    <form action={action} className="card stack">
      <FormMessage state={state} />
      {state.result?.errors.length ? (
        <div className="error">
          <p style={{ marginTop: 0 }}>These rows were skipped:</p>
          <ul>{state.result.errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      ) : null}
      <div>
        <label htmlFor="file">CSV file</label>
        <input id="file" name="file" type="file" accept=".csv,text/csv" required />
      </div>
      <div className="row">
        <SubmitButton pendingText="Importing…">Import</SubmitButton>
        <Link className="btn secondary" href="/app/items">Back to pricing database</Link>
      </div>
    </form>
  );
}
