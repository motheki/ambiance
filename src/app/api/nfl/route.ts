import { getNflDataset } from "../../../lib/nfl-server";
import { footballCacheControl } from "@/lib/football/cache-policy";
import { nflErrorResponse, parseNflSeason, publicSources } from "../../../lib/nflread";

export async function GET(request: Request): Promise<Response> {
  try {
    // Accessing request.url makes this request-time under Cache Components.
    // No removed dynamic/revalidate route options, no build-time DB writes.
    const season = parseNflSeason(new URL(request.url).searchParams);
    const dataset = await getNflDataset(season);
    return Response.json(publicSources(dataset), {
      headers: {
        "Cache-Control": dataset ? footballCacheControl(season) : "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return nflErrorResponse(error);
  }
}
