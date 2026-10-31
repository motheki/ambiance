import { createHash, timingSafeEqual } from "node:crypto";
import { importNflData } from "../../../../lib/nfl-server";
import { nflErrorResponse } from "../../../../lib/nflread";

// Supported with Cache Components in bundled Next 16.4 route-segment docs.
// Hosting plan must allow this duration; no schedule/config is installed here.
export const maxDuration = 240;

export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  // Fail closed BEFORE invoking the importer (including DDL/source probes).
  // Hashing gives timingSafeEqual equal-sized inputs even for malformed tokens.
  const valid =
    !!secret &&
    !!authorization &&
    authorization.length <= 4096 &&
    timingSafeEqual(
      createHash("sha256").update(authorization).digest(),
      createHash("sha256").update(`Bearer ${secret}`).digest(),
    );
  if (!valid)
    return Response.json(
      { code: "UNAUTHORIZED" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  try {
    const result = await importNflData();
    return Response.json(result, {
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return nflErrorResponse(error);
  }
}
