/** Next.js server adapter for game insights (win probability, betting lines). */
import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import { insightTtl } from "../../convex/insights/model";
import { CURRENT_CACHE, HISTORICAL_CACHE } from "./football/cache-policy";

export type GameInsights = NonNullable<FunctionReturnType<typeof api.insights.fetch.game>>;
export type InsightData = NonNullable<GameInsights["data"]>;
export type WinProbabilityPoint = InsightData["winProbability"][number];
export type BettingLine = InsightData["lines"][number];
export type InsightLeague = "nfl" | "cfb";

let cached: { url: string; client: ConvexHttpClient } | undefined;

/** What Convex has stored, or undefined when the stored read itself failed. */
async function stored(client: ConvexHttpClient, league: InsightLeague, id: string) {
  try {
    return await client.query(api.insights.read.game, { league, id });
  } catch {
    return undefined;
  }
}

async function insights(league: InsightLeague, id: string): Promise<GameInsights | null> {
  "use cache";
  cacheTag("insights", `insights:${league}:${id}`);
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new Error("NOT_CONFIGURED");
  if (!cached || cached.url !== url) cached = { url, client: new ConvexHttpClient(url) };
  const client = cached.client;
  // Stored results come from a query in milliseconds. The fetch action reads
  // ESPN on a runtime that takes seconds to start when idle, so it is only
  // awaited for a game that has never been read.
  const known = await stored(client, league, id);
  if (known === null) {
    cacheLife(CURRENT_CACHE);
    return null;
  }
  const doc = known?.stored;
  if (known && doc) {
    const fresh =
      doc.final === known.final &&
      Date.now() - doc.fetchedAt < insightTtl(doc.final, doc.data !== null);
    if (fresh) {
      // A finished game's record is settled; anything else is re-read in minutes.
      cacheLife(doc.final && doc.data ? HISTORICAL_CACHE : CURRENT_CACHE);
    } else {
      // Show what is stored now; a background read replaces it. The client is
      // shared by every request and sends its mutations one at a time, each
      // from whichever request began the line. A Worker ends a request that is
      // left waiting on another's work, so this one is sent on its own.
      await client
        .mutation(api.insights.read.refresh, { league, id }, { skipQueue: true })
        .catch(() => undefined);
      cacheLife(CURRENT_CACHE);
    }
    return { final: known.final, data: doc.data };
  }
  const result = await client.action(api.insights.fetch.game, { league, id });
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
