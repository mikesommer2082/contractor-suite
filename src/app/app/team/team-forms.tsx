"use client";

import { useActionState } from "react";
import { addMemberAction, changeRoleAction, removeMemberAction, resendInviteAction } from "../actions";
import { Field, FormMessage, SubmitButton } from "@/components/forms";
import type { Member } from "@/server/team";

const ROLES = [
  { value: "owner", label: "Owner" },
  { value: "estimator", label: "Estimator" },
  { value: "viewer", label: "Viewer" },
];

export function AddMemberForm() {
  const [state, action] = useActionState(addMemberAction, {});
  return (
    <form key={JSON.stringify(state.values ?? {})} action={action} className="card stack">
      <h2>Add a user</h2>
      <p className="note">They&apos;ll get an email with a link to set their password. Each added user raises the monthly subscription once billing starts.</p>
      <FormMessage state={state} />
      <div className="grid2">
        <Field label="Name" name="name" defaultValue={state.error ? state.values?.name : ""} />
        <Field label="Email" name="email" type="email" defaultValue={state.error ? state.values?.email : ""} />
      </div>
      <div>
        <label htmlFor="role">Role</label>
        <select id="role" name="role" defaultValue={state.values?.role || "estimator"}>
          {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      </div>
      <SubmitButton pendingText="Adding…">Add user</SubmitButton>
    </form>
  );
}

export function MemberRow({ member, manage, isMe }: { member: Member; manage: boolean; isMe: boolean }) {
  const [roleState, roleAction] = useActionState(changeRoleAction, {});
  const [removeState, removeAction] = useActionState(removeMemberAction, {});
  const [inviteState, inviteAction] = useActionState(resendInviteAction, {});
  const label = ROLES.find((r) => r.value === member.role)?.label;
  return (
    <tr>
      <td>
        {member.name} {isMe ? <span className="pill">You</span> : null} {member.pending ? <span className="pill">Invite pending</span> : null}
        <FormMessage state={roleState.error ? roleState : removeState.error ? removeState : inviteState} />
      </td>
      <td className="hide-sm">{member.email}</td>
      <td>
        {manage ? (
          <form action={roleAction} className="row">
            <input type="hidden" name="userId" value={member.userId} />
            <select name="role" defaultValue={member.role} aria-label={`Role for ${member.name}`} style={{ width: "auto" }}>
              {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            <SubmitButton className="btn small secondary" pendingText="…">Save</SubmitButton>
          </form>
        ) : label}
      </td>
      {manage ? (
        <td>
          <div className="row">
            {member.pending ? (
              <form action={inviteAction}>
                <input type="hidden" name="userId" value={member.userId} />
                <SubmitButton className="btn small secondary" pendingText="…">Resend invite</SubmitButton>
              </form>
            ) : null}
            {!isMe ? (
              <form action={removeAction} onSubmit={(e) => { if (!window.confirm(`Remove ${member.name}? They will lose access.`)) e.preventDefault(); }}>
                <input type="hidden" name="userId" value={member.userId} />
                <SubmitButton className="btn small danger" pendingText="…">Remove</SubmitButton>
              </form>
            ) : null}
          </div>
        </td>
      ) : null}
    </tr>
  );
}
