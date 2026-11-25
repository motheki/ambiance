/** Next.js server adapter for game insights (win probability, betting lines). */
import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import { CURRENT_CACHE, HISTORICAL_CACHE } from "./football/cache-policy";

export type GameInsights = NonNullable<FunctionReturnType<typeof api.insights.fetch.game>>;
export type InsightData = NonNullable<GameInsights["data"]>;
export type WinProbabilityPoint = InsightData["winProbability"][number];
export type BettingLine = InsightData["lines"][number];
export type InsightLeague = "nfl" | "cfb";

let cached: { url: string; client: ConvexHttpClient } | undefined;

async function insights(league: InsightLeague, id: string) {
  "use cache";
  cacheTag("insights", `insights:${league}:${id}`);
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new Error("NOT_CONFIGURED");
  if (!cached || cached.url !== url) cached = { url, client: new ConvexHttpClient(url) };
  const result = await cached.client.action(api.insights.fetch.game, { league, id });
  // A finished game's record is settled; anything else is re-read in minutes.
  cacheLife(result?.final && result.data ? HISTORICAL_CACHE : CURRENT_CACHE);
  return result;
}

/** Null when unavailable for any reason: insights never break a game page. */
export async function getGameInsights(league: InsightLeague, id: string) {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) return null;
  try {
    return await insights(league, id);
  } catch {
    console.error("[convex] Game insights unavailable");
    return null;
  }
}
