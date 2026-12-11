import { describe, it, expect, beforeAll } from "vitest";
import { db, newCompany, newMember } from "./helpers";
import type { TenantContext } from "@/server/context";
import { createCategory, getCategory, listCategories, updateCategory, deleteCategory } from "@/server/categories";
import { listMembers, changeRole, removeMember, resendInvite } from "@/server/team";
import { getCompany, renameCompany } from "@/server/company";

// Company A must never see or change company B's data, even by guessing ids.
describe("data isolation between companies", () => {
  let a: TenantContext, b: TenantContext, bCategory: number, bMember: TenantContext;

  beforeAll(async () => {
    a = await newCompany("Company A");
    b = await newCompany("Company B");
    bCategory = await createCategory(await db(), b, { name: "Lumber", markupBp: 2500 });
    bMember = await newMember(b, "estimator");
  });

  it("lists only the caller's own categories", async () => {
    const d = await db();
    await createCategory(d, a, { name: "Lumber", markupBp: 1000 });
    const mine = await listCategories(d, a);
    expect(mine.every((c) => c.companyId === a.companyId)).toBe(true);
    expect(mine.map((c) => c.id)).not.toContain(bCategory);
  });

  it("cannot read, change or delete another company's category by id", async () => {
    const d = await db();
    await expect(getCategory(d, a, bCategory)).rejects.toThrow(/not found/i);
    await expect(updateCategory(d, a, bCategory, { name: "Hacked", markupBp: 0 })).rejects.toThrow(/not found/i);
    await expect(deleteCategory(d, a, bCategory)).rejects.toThrow(/not found/i);
    const still = await getCategory(d, b, bCategory);
    expect(still).toMatchObject({ name: "Lumber", markupBp: 2500 });
  });

  it("cannot see or manage another company's team", async () => {
    const d = await db();
    const members = await listMembers(d, a);
    expect(members.map((m) => m.userId)).not.toContain(bMember.userId);
    await expect(changeRole(d, a, bMember.userId, "viewer")).rejects.toThrow(/not on your team/);
    await expect(removeMember(d, a, bMember.userId)).rejects.toThrow(/not on your team/);
    await expect(resendInvite(d, a, bMember.userId)).rejects.toThrow(/not on your team/);
    const bTeam = await listMembers(d, b);
    expect(bTeam.find((m) => m.userId === bMember.userId)?.role).toBe("estimator");
  });

  it("only reads and renames the caller's own company", async () => {
    const d = await db();
    expect((await getCompany(d, a)).name).toBe("Company A");
    await renameCompany(d, a, "Company A Renamed");
    expect((await getCompany(d, b)).name).toBe("Company B");
  });
});

describe("roles", () => {
  it("lets estimators edit data but not manage the team or company", async () => {
    const d = await db();
    const owner = await newCompany();
    const est = await newMember(owner, "estimator");
    const id = await createCategory(d, est, { name: "Paint", markupBp: 3000 });
    await updateCategory(d, est, id, { name: "Paint", markupBp: 3500 });
    await expect(renameCompany(d, est, "Nope")).rejects.toThrow(/permission/);
    await expect(changeRole(d, est, owner.userId, "viewer")).rejects.toThrow(/permission/);
  });

  it("lets viewers look but not change anything", async () => {
    const d = await db();
    const owner = await newCompany();
    const viewer = await newMember(owner, "viewer");
    expect(await listCategories(d, viewer)).toEqual([]);
    await expect(createCategory(d, viewer, { name: "X", markupBp: 0 })).rejects.toThrow(/permission/);
  });

  it("always keeps at least one owner", async () => {
    const d = await db();
    const owner = await newCompany();
    await expect(changeRole(d, owner, owner.userId, "estimator")).rejects.toThrow(/at least one owner/);
    const second = await newMember(owner, "owner");
    await changeRole(d, owner, second.userId, "viewer");
    await removeMember(d, owner, second.userId);
    expect((await listMembers(d, owner)).length).toBe(1);
  });
});
