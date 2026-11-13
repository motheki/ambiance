import { getGameProfile } from "../../../../../lib/nfl-server";
import { footballCacheControl } from "@/lib/football/cache-policy";
import { NflError, nflErrorResponse } from "../../../../../lib/nflread";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (new URL(request.url).searchParams.size)
      throw new NflError("INVALID_REQUEST", 400);
    const { id } = await params;
    const profile = await getGameProfile(id);
    return Response.json(profile, {
      status: profile ? 200 : 404,
      headers: {
        "Cache-Control": profile
          ? footballCacheControl(profile.game.season)
          : "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return nflErrorResponse(error);
  }
}
