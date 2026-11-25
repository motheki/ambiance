import { getSuggestions, SUGGEST_CACHE_CONTROL } from "@/lib/search-server";
import { parseSuggestParams } from "@/lib/football/search";
import { nflErrorResponse } from "@/lib/nflread";

/** GET /api/search/suggest?q=&league=all|nfl|college&limit=1..12 */
export async function GET(request: Request): Promise<Response> {
  try {
    // Reading request.url makes this request-time under Cache Components.
    const input = parseSuggestParams(new URL(request.url).searchParams);
    return Response.json(await getSuggestions(input), {
      headers: {
        "Cache-Control": SUGGEST_CACHE_CONTROL,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    // 400 for invalid parameters, 503 for an unavailable backend; never a trace.
    return nflErrorResponse(error);
  }
}
