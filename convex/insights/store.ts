import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import { insight, league } from "./model";

const cachedDoc = v.object({
  espnId: v.union(v.string(), v.null()),
  final: v.boolean(),
  fetchedAt: v.number(),
  data: v.union(insight, v.null()),
});

export const cached = internalQuery({
  args: { league, gameId: v.string() },
  returns: v.union(cachedDoc, v.null()),
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query("gameInsights")
      .withIndex("by_league_and_game", (q) => q.eq("league", args.league).eq("gameId", args.gameId))
      .unique();
    return doc
      ? { espnId: doc.espnId, final: doc.final, fetchedAt: doc.fetchedAt, data: doc.data }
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
    const existing = await ctx.db
      .query("gameInsights")
      .withIndex("by_league_and_game", (q) => q.eq("league", args.league).eq("gameId", args.gameId))
      .unique();
    const doc = { ...args, fetchedAt: Date.now() };
    if (existing) await ctx.db.replace("gameInsights", existing._id, doc);
    else await ctx.db.insert("gameInsights", doc);
    return null;
  },
});

/** The facts the fetcher needs about a college game: ESPN's id is the game id. */
export const cfbTarget = internalQuery({
  args: { id: v.string() },
  returns: v.union(v.object({ espnId: v.string(), final: v.boolean() }), v.null()),
  handler: async (ctx, { id }) => {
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
  },
});
