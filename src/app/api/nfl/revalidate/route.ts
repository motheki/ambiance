import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { revalidationTags } from "@/lib/football/cache-policy";
import { NflError, nflErrorResponse } from "@/lib/nflread";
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
  try {
    // Scope is explicit in the URL; reject bodies rather than silently ignoring a scope.
    // Read it: a Worker hands a POST without a body an empty stream, not null.
    if ((await request.text()) !== "") throw new NflError("INVALID_REVALIDATION", 400);
    const tags = revalidationTags(new URL(request.url).searchParams);
    for (const tag of tags) revalidateTag(tag, { expire: 0 });
    return Response.json({ revalidated: true, tags }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return nflErrorResponse(error);
  }
}
