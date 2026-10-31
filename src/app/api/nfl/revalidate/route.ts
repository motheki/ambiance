import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
/** Operator-only cache invalidation after a separately confirmed CLI import. No DB writes. */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET,
    authorization = request.headers.get("authorization");
  if (
    !secret ||
    !authorization ||
    authorization.length > 4096 ||
    !timingSafeEqual(
      createHash("sha256").update(authorization).digest(),
      createHash("sha256").update(`Bearer ${secret}`).digest(),
    )
  )
    return Response.json(
      { code: "UNAUTHORIZED" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  revalidateTag("football", { expire: 0 });
  return Response.json(
    { revalidated: true },
    { headers: { "Cache-Control": "no-store" } },
  );
}
