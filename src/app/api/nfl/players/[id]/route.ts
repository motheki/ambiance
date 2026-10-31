import { getPlayerProfile } from "../../../../../lib/nfl-server";
import { nflErrorResponse, parseNflSeason } from "../../../../../lib/nflread";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const profile = await getPlayerProfile(
      id,
      parseNflSeason(new URL(request.url).searchParams),
    );
    return Response.json(profile, {
      status: profile ? 200 : 404,
      headers: {
        "Cache-Control": profile
          ? "public, max-age=60, s-maxage=300"
          : "no-store",
      },
    });
  } catch (error) {
    return nflErrorResponse(error);
  }
}
