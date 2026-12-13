"use client";

import { useActionState } from "react";
import { deleteCategoryAction, saveCategoryAction } from "../pricing-actions";
import { FormMessage, SubmitButton } from "@/components/forms";

type Main = { id: number; name: string };

export function NewCategoryForm({ mains }: { mains: Main[] }) {
  const [state, action] = useActionState(saveCategoryAction, {});
  const v = (k: string) => (state.error ? state.values?.[k] ?? "" : "");
  return (
    <form key={JSON.stringify(state.values ?? {})} action={action} className="card stack">
      <h2>Add a category or sub-category</h2>
      <FormMessage state={state} />
      <div className="grid2">
        <div>
          <label htmlFor="new-name">Name</label>
          <input id="new-name" name="name" required defaultValue={v("name")} />
        </div>
        <div>
          <label htmlFor="new-parent">Inside</label>
          <select id="new-parent" name="parentId" defaultValue={v("parentId")}>
            <option value="">Nothing (main category)</option>
            {mains.map((m) => <option key={m.id} value={m.id}>Sub-category of {m.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="new-markup">Markup %</label>
          <input id="new-markup" name="markup" inputMode="decimal" placeholder="25, or blank to use the main category's" defaultValue={v("markup")} />
        </div>
        <div>
          <label htmlFor="new-position">Order</label>
          <input id="new-position" name="position" inputMode="numeric" placeholder="0" defaultValue={v("position")} />
        </div>
      </div>
      <SubmitButton pendingText="Adding…">Add</SubmitButton>
    </form>
  );
}

export function CategoryRow({ id, name, depth, parentId, markup, effectiveMarkup, position, mains, hasChildren, canEdit }: {
  id: number; name: string; depth: 0 | 1; parentId: number | null; markup: string; effectiveMarkup: string; position: string;
  mains: Main[]; hasChildren: boolean; canEdit: boolean;
}) {
  const [state, action] = useActionState(saveCategoryAction, {});
  const [delState, delAction] = useActionState(deleteCategoryAction, {});
  const indent = { paddingLeft: depth ? 28 : 8 };
  const parentName = mains.find((m) => m.id === parentId)?.name ?? "";
  if (!canEdit) {
    return (
      <tr>
        <td style={indent}>{depth ? "↳ " : ""}{name}</td>
        <td>{parentName}</td>
        <td>{effectiveMarkup}%{markup === "" && depth ? <span className="note"> (from {parentName})</span> : null}</td>
        <td>{position}</td>
      </tr>
    );
  }
  const formId = `cat-${id}`;
  return (
    <tr style={{ background: depth ? undefined : "var(--soft)" }}>
      <td style={indent}>
        <form id={formId} action={action}>
          <input type="hidden" name="id" value={id} />
        </form>
        <div className="row" style={{ flexWrap: "nowrap" }}>
          {depth ? <span className="note">↳</span> : null}
          <input form={formId} name="name" defaultValue={name} aria-label="Category name" required style={{ fontWeight: depth ? 400 : 700 }} />
        </div>
        <FormMessage state={state.error || state.ok ? state : delState} />
      </td>
      <td>
        <select form={formId} name="parentId" defaultValue={parentId ?? ""} aria-label={`Inside, for ${name}`} disabled={hasChildren} style={{ width: 170 }}>
          <option value="">Main category</option>
          {mains.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        {hasChildren ? <input form={formId} type="hidden" name="parentId" value="" /> : null}
      </td>
      <td>
        <input form={formId} name="markup" defaultValue={markup} aria-label={`Markup percent for ${name}`} inputMode="decimal" style={{ width: 90 }} placeholder={depth ? `${effectiveMarkup} (main)` : "0"} />
      </td>
      <td>
        <input form={formId} name="position" defaultValue={position} aria-label={`Order for ${name}`} inputMode="numeric" style={{ width: 64 }} />
      </td>
      <td style={{ whiteSpace: "nowrap" }}>
        <button form={formId} type="submit" className="btn small secondary">Save</button>{" "}
        <form action={delAction} style={{ display: "inline" }} onSubmit={(e) => {
          const msg = depth ? `Delete ${name}? Its items move up to ${parentName}.` : hasChildren ? `Delete ${name}? Its sub-categories become main categories, and its own items will have no category.` : `Delete ${name}? Its items will have no category.`;
          if (!window.confirm(msg)) e.preventDefault();
        }}>
          <input type="hidden" name="id" value={id} />
          <SubmitButton className="btn small danger" pendingText="…">Delete</SubmitButton>
        </form>
      </td>
    </tr>
  );
}
