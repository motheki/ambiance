import { getGameProfile } from "../../../../../lib/nfl-server";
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
          ? "public, max-age=60, s-maxage=300"
          : "no-store",
      },
    });
  } catch (error) {
    return nflErrorResponse(error);
  }
}
