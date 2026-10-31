import { searchPlayers } from "../../../../lib/nfl-server";
import {
  NflError,
  nflErrorResponse,
  validateNflSeason,
} from "../../../../lib/nflread";
export async function GET(request: Request): Promise<Response> {
  try {
    const p = new URL(request.url).searchParams;
    if (
      [...p.keys()].some(
        (k) =>
          !["query", "season", "team", "position", "limit", "offset"].includes(
            k,
          ) || p.getAll(k).length !== 1,
      )
    )
      throw new NflError("INVALID_SEARCH", 400);
    const number = (key: string) => {
      const value = p.get(key);
      if (value === null) return undefined;
      if (!/^\d{1,4}$/.test(value)) throw new NflError("INVALID_SEARCH", 400);
      return Number(value);
    };
    const season = number("season");
    if (season !== undefined) validateNflSeason(season);
    return Response.json(
      await searchPlayers({
        query: p.get("query") ?? "",
        season,
        team: p.get("team") ?? undefined,
        position: p.get("position") ?? undefined,
        limit: number("limit"),
        offset: number("offset"),
      }),
      {
        headers: {
          "Cache-Control": "public, max-age=30, s-maxage=60",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } catch (error) {
    return nflErrorResponse(error);
  }
}
