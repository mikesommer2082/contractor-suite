"use client";

import { useActionState } from "react";
import { deleteCategoryAction, saveCategoryAction } from "../pricing-actions";
import { FormMessage, SubmitButton } from "@/components/forms";

export function NewCategoryForm() {
  const [state, action] = useActionState(saveCategoryAction, {});
  return (
    <form action={action} className="card stack">
      <h2>Add a category</h2>
      <FormMessage state={state} />
      <div className="grid2">
        <div>
          <label htmlFor="new-name">Name</label>
          <input id="new-name" name="name" required defaultValue={state.error ? state.values?.name : ""} />
        </div>
        <div>
          <label htmlFor="new-markup">Markup %</label>
          <input id="new-markup" name="markup" inputMode="decimal" placeholder="25" defaultValue={state.error ? state.values?.markup : ""} />
        </div>
      </div>
      <SubmitButton pendingText="Adding…">Add category</SubmitButton>
    </form>
  );
}

export function CategoryRow({ id, name, markup, canEdit }: { id: number; name: string; markup: string; canEdit: boolean }) {
  const [state, action] = useActionState(saveCategoryAction, {});
  const [delState, delAction] = useActionState(deleteCategoryAction, {});
  if (!canEdit) {
    return <tr><td>{name}</td><td>{markup}%</td></tr>;
  }
  return (
    <tr>
      <td colSpan={2}>
        <form action={action} className="row">
          <input type="hidden" name="id" value={id} />
          <input name="name" defaultValue={name} aria-label="Category name" style={{ flex: "2 1 160px", width: "auto" }} required />
          <input name="markup" defaultValue={markup} aria-label="Markup percent" inputMode="decimal" style={{ flex: "0 1 90px", width: "auto" }} />
          <SubmitButton className="btn small secondary" pendingText="…">Save</SubmitButton>
        </form>
        <FormMessage state={state.error || state.ok ? state : delState} />
      </td>
      <td>
        <form action={delAction} onSubmit={(e) => { if (!window.confirm(`Delete ${name}? Its items will have no category.`)) e.preventDefault(); }}>
          <input type="hidden" name="id" value={id} />
          <SubmitButton className="btn small danger" pendingText="…">Delete</SubmitButton>
        </form>
      </td>
    </tr>
  );
}
