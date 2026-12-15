"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { errorState, field, type FormState } from "@/server/form";
import { addMember, changeRole, removeMember, resendInvite } from "@/server/team";
import { renameCompany } from "@/server/company";
import { changePassword, sendVerification } from "@/server/accounts";
import { mailConfigured } from "@/server/mail";
import { billingEnabled, syncSeats } from "@/server/billing";
import { realBilling, stripeConfigured } from "@/server/stripe";

// Keeps the subscription's extra-user count in step with the team. A failure here
// doesn't undo the team change; the count is fixed again at the next Stripe update or renewal.
async function updateSeats(companyId: number) {
  if (!billingEnabled() || !stripeConfigured()) return;
  try {
    await syncSeats(await getDb(), realBilling(), companyId);
  } catch (err) {
    console.error("Seat sync failed", companyId, err);
  }
}

const NO_MAIL = " Email isn't set up on the site yet, so the invite email was not sent.";

export async function addMemberAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  const values = { name: field(form, "name"), email: field(form, "email"), role: field(form, "role") };
  try {
    const { emailed } = await addMember(await getDb(), ctx, values);
    await updateSeats(ctx.companyId);
    revalidatePath("/app/team");
    return { ok: `Added ${values.name}.` + (emailed ? " We emailed them a link to set their password." : NO_MAIL) };
  } catch (err) {
    return errorState(err, values);
  }
}

export async function changeRoleAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  try {
    await changeRole(await getDb(), ctx, Number(field(form, "userId")), field(form, "role"));
    revalidatePath("/app/team");
    return { ok: "Role updated." };
  } catch (err) {
    return errorState(err);
  }
}

export async function removeMemberAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  try {
    await removeMember(await getDb(), ctx, Number(field(form, "userId")));
    await updateSeats(ctx.companyId);
    revalidatePath("/app/team");
    return { ok: "Removed." };
  } catch (err) {
    return errorState(err);
  }
}

export async function resendInviteAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  try {
    const sent = await resendInvite(await getDb(), ctx, Number(field(form, "userId")));
    return sent ? { ok: "Invite sent again." } : { error: NO_MAIL.trim() };
  } catch (err) {
    return errorState(err);
  }
}

export async function renameCompanyAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  try {
    await renameCompany(await getDb(), ctx, field(form, "name"));
    revalidatePath("/app", "layout");
    return { ok: "Company name saved." };
  } catch (err) {
    return errorState(err);
  }
}

export async function changePasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  if (field(form, "next") !== field(form, "confirm")) return { error: "The two new passwords don't match." };
  try {
    await changePassword(await getDb(), ctx.userId, field(form, "current"), field(form, "next"));
    return { ok: "Password changed." };
  } catch (err) {
    return errorState(err);
  }
}

export async function resendVerificationAction(): Promise<FormState> {
  const { ctx } = await requireContext();
  if (!mailConfigured()) return { error: "Email isn't set up on the site yet, so we can't send the confirmation." };
  try {
    await sendVerification(await getDb(), ctx.userId);
    return { ok: "Confirmation email sent. Check your inbox." };
  } catch (err) {
    return errorState(err);
  }
}

export async function saveThemeAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  try {
    const { saveTheme } = await import("@/server/company");
    await saveTheme(await getDb(), ctx, field(form, "theme"));
  } catch (err) {
    return errorState(err);
  }
  revalidatePath("/app", "layout");
  return { ok: "Theme saved." };
}

export async function saveLogoAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await requireContext();
  try {
    const { saveLogo, removeLogo } = await import("@/server/company");
    if (field(form, "remove") === "1") await removeLogo(await getDb(), ctx);
    else {
      const file = form.get("logo");
      if (!(file instanceof File) || file.size === 0) return { error: "Choose an image file." };
      await saveLogo(await getDb(), ctx, Buffer.from(await file.arrayBuffer()));
    }
  } catch (err) {
    return errorState(err);
  }
  revalidatePath("/app", "layout");
  return { ok: field(form, "remove") === "1" ? "Logo removed." : "Logo saved." };
}
