import { createHash, timingSafeEqual } from "node:crypto";
import { importNflData } from "../../../../lib/nfl-server";
import { nflErrorResponse } from "../../../../lib/nflread";
import { nextHistoricalSeason } from "../../../../lib/football/cron";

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
  // No implicit cutover/write enablement when this code is deployed.
  if (
    process.env.FOOTBALL_IMPORT_ENABLED !== "true" ||
    process.env.FOOTBALL_CONFIRM_DATABASE !== "my_db"
  )
    return Response.json(
      { code: "IMPORT_DISABLED" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  try {
    const deadline = Date.now() + 210_000;
    const year = new Date().getUTCFullYear();
    const result = [];
    result.push(
      ...(await importNflData({
        from: year,
        to: year,
        maxGames: 6,
        resume: true,
        recent: true,
        rosters: true,
        athleteStats: true,
        deadline,
      })),
    );
    if (Date.now() + 75_000 < deadline)
      result.push(
        ...(await importNflData({
          from: year - 1,
          to: year - 1,
          maxGames: 2,
          resume: true,
          deadline,
        })),
      );
    if (Date.now() + 75_000 < deadline) {
      const historical = await nextHistoricalSeason();
      result.push(
        ...(await importNflData({
          from: historical,
          to: historical,
          maxGames: 2,
          resume: true,
          deadline,
        })),
      );
    }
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
