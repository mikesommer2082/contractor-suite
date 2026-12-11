import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requireContext } from "@/server/session";
import { getJob } from "@/server/refresh";
import { RefreshProgress } from "./refresh-progress";

export default async function RefreshPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireContext();
  const id = Number((await params).id);
  let job;
  try {
    job = await getJob(await getDb(), ctx, id);
  } catch {
    notFound();
  }
  return (
    <>
      <h1>Price refresh</h1>
      <RefreshProgress initial={JSON.parse(JSON.stringify(job))} />
    </>
  );
}
