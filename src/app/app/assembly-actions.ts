"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { errorState, field } from "@/server/form";
import { createAssembly, deleteAssembly, duplicateAssembly, updateAssembly, type AssemblyInput } from "@/server/assemblies";

// Called by the assembly editor with the whole assembly. Creates it when id is null.
export async function saveAssemblyAction(id: number | null, input: AssemblyInput): Promise<{ error?: string; id?: number }> {
  const { ctx } = await requireContext();
  try {
    const db = await getDb();
    let saved = id;
    if (id) await updateAssembly(db, ctx, id, input);
    else saved = await createAssembly(db, ctx, input);
    revalidatePath("/app/assemblies");
    return { id: saved ?? undefined };
  } catch (err) {
    return { error: errorState(err).error };
  }
}

export async function deleteAssemblyAction(form: FormData) {
  const { ctx } = await requireContext();
  await deleteAssembly(await getDb(), ctx, Number(field(form, "id")));
  revalidatePath("/app/assemblies");
  redirect("/app/assemblies");
}

export async function duplicateAssemblyAction(form: FormData) {
  const { ctx } = await requireContext();
  const id = await duplicateAssembly(await getDb(), ctx, Number(field(form, "id")));
  revalidatePath("/app/assemblies");
  redirect(`/app/assemblies/${id}`);
}
