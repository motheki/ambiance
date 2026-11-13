import { getPlayerProfile } from "../../../../../lib/nfl-server";
import { footballCacheControl } from "@/lib/football/cache-policy";
import { nflErrorResponse, parseNflSeason } from "../../../../../lib/nflread";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const season = parseNflSeason(new URL(request.url).searchParams);
    const profile = await getPlayerProfile(id, season);
    return Response.json(profile, {
      status: profile ? 200 : 404,
      headers: {
        "Cache-Control": profile
          ? footballCacheControl(
              season === undefined ? undefined : profile.player.season,
            )
          : "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return nflErrorResponse(error);
  }
}
