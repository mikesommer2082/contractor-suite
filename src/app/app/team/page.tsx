import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { listMembers } from "@/server/team";
import { can } from "@/server/permissions";
import { AddMemberForm, MemberRow } from "./team-forms";

export default async function TeamPage() {
  const { ctx } = await requireContext();
  const members = await listMembers(await getDb(), ctx);
  const manage = can(ctx.role, "team.manage");
  return (
    <>
      <h1>Team</h1>
      <div className="card">
        <table>
          <thead>
            <tr><th>Name</th><th className="hide-sm">Email</th><th>Role</th>{manage ? <th></th> : null}</tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <MemberRow key={m.userId} member={m} manage={manage} isMe={m.userId === ctx.userId} />
            ))}
          </tbody>
        </table>
        <p className="note" style={{ marginTop: 12 }}>
          Owners manage billing and users. Estimators edit prices and estimates. Viewers can only look.
        </p>
      </div>
      {manage ? <AddMemberForm /> : null}
    </>
  );
}
