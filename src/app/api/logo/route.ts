import { getDb } from "@/db";
import { getCurrentUser } from "@/server/session";
import { getLogo } from "@/server/company";

// The signed-in company's logo. Cached by the browser; the page adds ?v=<fingerprint>
// so a new logo shows right away.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("Not signed in", { status: 401 });
  const logo = await getLogo(await getDb(), { userId: user.userId, companyId: user.companyId, role: user.role });
  if (!logo) return new Response("No logo", { status: 404 });
  return new Response(new Uint8Array(logo.bytes), {
    headers: {
      "Content-Type": logo.type,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
