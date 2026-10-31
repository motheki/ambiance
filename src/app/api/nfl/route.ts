import { getNflDataset } from "../../../lib/nfl-server";
import { nflErrorResponse, parseNflSeason } from "../../../lib/nflread";

export async function GET(request: Request): Promise<Response> {
  try {
    // Accessing request.url makes this request-time under Cache Components.
    // No removed dynamic/revalidate route options, no build-time DB writes.
    const season = parseNflSeason(new URL(request.url).searchParams);
    const dataset = await getNflDataset(season);
    return Response.json(dataset, {
      headers: {
        "Cache-Control": dataset
          ? "public, max-age=60, s-maxage=300, stale-while-revalidate=60"
          : "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return nflErrorResponse(error);
  }
}
