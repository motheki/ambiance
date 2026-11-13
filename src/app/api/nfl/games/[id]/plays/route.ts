import { getGamePlays } from "@/lib/nfl-server";
import { parseGamePlays } from "@/lib/football/plays";
import { nflErrorResponse } from "@/lib/nflread";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const input = parseGamePlays(id, new URL(request.url).searchParams);
    return Response.json(await getGamePlays(input), {
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return nflErrorResponse(error);
  }
}
