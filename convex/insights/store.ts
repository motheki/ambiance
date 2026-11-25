import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "../_generated/server";
import { nflInsightTarget } from "../football";
import { packJson, unpackJson } from "../pack";
import { insight, league, type Insight, type League } from "./model";

/** The insight a stored document holds; null when ESPN held nothing. */
export function insightData(doc: Doc<"gameInsights">): Insight | null {
  if (doc.packed !== undefined) return doc.packed ? unpackJson<Insight>(doc.packed) : null;
  return doc.data ?? null;
}

/** Whether ESPN held anything for the game, without unpacking it. */
export const insightFound = (doc: Doc<"gameInsights">) =>
  doc.packed !== undefined ? doc.packed !== null : (doc.data ?? null) !== null;

const cachedDoc = v.object({
  espnId: v.union(v.string(), v.null()),
  final: v.boolean(),
  fetchedAt: v.number(),
  data: v.union(insight, v.null()),
});

/** The stored document for one game, if any. */
export function storedInsight(ctx: QueryCtx, kind: League, gameId: string) {
  return ctx.db
    .query("gameInsights")
    .withIndex("by_league_and_game", (q) => q.eq("league", kind).eq("gameId", gameId))
    .unique();
}

export const cached = internalQuery({
  args: { league, gameId: v.string() },
  returns: v.union(cachedDoc, v.null()),
  handler: async (ctx, args) => {
    const doc = await storedInsight(ctx, args.league, args.gameId);
    return doc
      ? { espnId: doc.espnId, final: doc.final, fetchedAt: doc.fetchedAt, data: insightData(doc) }
      : null;
  },
});

export const save = internalMutation({
  args: {
    league,
    gameId: v.string(),
    espnId: v.union(v.string(), v.null()),
    final: v.boolean(),
    data: v.union(insight, v.null()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await storedInsight(ctx, args.league, args.gameId);
    // Replacing drops any pending refresh mark: this read answered it.
    const { data, ...game } = args;
    const doc = { ...game, packed: data ? packJson(data) : null, fetchedAt: Date.now() };
    if (existing) await ctx.db.replace("gameInsights", existing._id, doc);
    else await ctx.db.insert("gameInsights", doc);
    return null;
  },
});

/** The facts the fetcher needs about a college game: ESPN's id is the game id. */
export async function cfbInsightTarget(ctx: QueryCtx, id: string) {
  if (!/^\d{1,12}$/.test(id)) return null;
  const rows = await ctx.db
    .query("cfbGames")
    .withIndex("by_game", (q) => q.eq("gameId", id))
    .take(8);
  for (const row of rows) {
    const season = await ctx.db
      .query("cfbSeasons")
      .withIndex("by_season", (q) => q.eq("season", row.season))
      .unique();
    if (season?.active === row.generation) return { espnId: row.gameId, final: row.completed };
  }
  return null;
}

export const cfbTarget = internalQuery({
  args: { id: v.string() },
  returns: v.union(v.object({ espnId: v.string(), final: v.boolean() }), v.null()),
  handler: (ctx, { id }) => cfbInsightTarget(ctx, id),
});

/** Whether a published game has finished; null when it is not published here. */
export async function insightFinal(ctx: QueryCtx, kind: League, id: string) {
  if (id.length > 32) return null;
  const target = kind === "cfb" ? await cfbInsightTarget(ctx, id) : await nflInsightTarget(ctx, id);
  return target ? target.final : null;
}
