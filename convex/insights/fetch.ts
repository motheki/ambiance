"use node";
/** On-demand game insights. A game page asks for one game; the answer is read
 * from ESPN at most once per freshness window (see `insightTtl`) and stored, so
 * page traffic never becomes upstream traffic. Only games published in this
 * deployment can be requested. */
import { v, type Infer } from "convex/values";
import { NoDataError } from "sportsdataverse";
import { internal } from "../_generated/api";
import { action, internalAction, type ActionCtx } from "../_generated/server";
import { sdv, withSdv } from "../sdv/client";
import { scoreboardEvents } from "../sdv/espn_rows";
import { insight, insightTtl, league, modelInsight, scoreboardDay, type League } from "./model";

type Cached = {
  espnId: string | null;
  final: boolean;
  fetchedAt: number;
  data: Infer<typeof insight> | null;
};
const result = v.object({
  final: v.boolean(),
  data: v.union(insight, v.null()),
});

type Espn = Record<string, (params: Record<string, unknown>) => Promise<unknown>>;
const nfl = () => sdv.nfl as unknown as Espn;
const cfb = () => sdv.cfb as unknown as Espn;

/** ESPN answers an unknown or empty resource with NoDataError: that is "none". */
async function optional(read: () => Promise<unknown>) {
  try {
    return await read();
  } catch (error) {
    if (error instanceof NoDataError) return null;
    throw error;
  }
}

/** An NFL game is stored under its nflverse id; ESPN's id comes from that
 * day's scoreboard, matched on the home and away franchise. */
async function nflEventId(target: {
  season: number;
  date: string;
  homeTeam: string;
  awayTeam: string;
}) {
  const day = scoreboardDay(target.date);
  if (!day) return null;
  const payload = await optional(() => nfl().espnNflScoreboard({ dates: day, limit: 100 }));
  const event = scoreboardEvents(payload, target.season).find(
    (e) => e.home.id === target.homeTeam && e.away.id === target.awayTeam,
  );
  return event?.id ?? null;
}

async function read(kind: League, espnId: string) {
  const espn = kind === "nfl" ? nfl() : cfb();
  const [summary, odds] = await Promise.all([
    optional(() =>
      espn[kind === "nfl" ? "espnNflSummary" : "espnCfbSummary"]({
        event_id: espnId,
      }),
    ),
    optional(() =>
      espn[kind === "nfl" ? "espnNflGameOdds" : "espnCfbGameOdds"]({
        event_id: espnId,
      }),
    ),
  ]);
  return modelInsight(summary, odds);
}

type Target = { final: boolean; espnId: () => Promise<string | null> };
async function resolve(ctx: ActionCtx, kind: League, id: string): Promise<Target | null> {
  if (kind === "cfb") {
    const target: { espnId: string; final: boolean } | null = await ctx.runQuery(
      internal.insights.store.cfbTarget,
      { id },
    );
    return target && { final: target.final, espnId: async () => target.espnId };
  }
  const target: {
    season: number;
    date: string;
    homeTeam: string;
    awayTeam: string;
    final: boolean;
  } | null = await ctx.runQuery(internal.football.insightTarget, { id });
  return target && { final: target.final, espnId: () => nflEventId(target) };
}

/** Answer from storage while it is fresh; otherwise read ESPN and store it. */
async function load(
  ctx: ActionCtx,
  kind: League,
  id: string,
): Promise<Infer<typeof result> | null> {
  if (id.length > 32) return null;
  const target = await resolve(ctx, kind, id);
  if (!target) return null;
  const cached: Cached | null = await ctx.runQuery(internal.insights.store.cached, {
    league: kind,
    gameId: id,
  });
  const fresh =
    cached &&
    cached.final === target.final &&
    Date.now() - cached.fetchedAt < insightTtl(cached.final, cached.data !== null);
  if (fresh) return { final: cached.final, data: cached.data };
  try {
    const fetched = await withSdv(fetch, AbortSignal.timeout(25_000), async () => {
      const espnId = cached?.espnId ?? (await target.espnId());
      return { espnId, data: espnId ? await read(kind, espnId) : null };
    });
    await ctx.runMutation(internal.insights.store.save, {
      league: kind,
      gameId: id,
      espnId: fetched.espnId,
      final: target.final,
      data: fetched.data,
    });
    return { final: target.final, data: fetched.data };
  } catch {
    // A failed read keeps what is stored; the next request tries again.
    console.error("[insights] ESPN read failed");
    return { final: target.final, data: cached?.data ?? null };
  }
}

/** Win probability and betting lines for one published game; null when the
 * game is not published here. `data` is null when ESPN holds neither. Pages
 * read storage through `insights/read:game` first and call this only for a game
 * that has never been read: this runtime starts slowly when idle. */
export const game = action({
  args: { league, id: v.string() },
  returns: v.union(result, v.null()),
  handler: (ctx, args) => load(ctx, args.league, args.id),
});

/** A stale stored game read again in the background (see `insights/read:refresh`). */
export const refresh = internalAction({
  args: { league, id: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await load(ctx, args.league, args.id);
    return null;
  },
});
