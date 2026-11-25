import { defineTable } from "convex/server";
import { v } from "convex/values";
import { insight, league } from "./model";

/** On-demand cache of ESPN game insights, one document per game. `data` is null
 * when ESPN holds nothing for the game; `final` records whether the game had
 * finished when it was read, so a game read before it ended is read again. */
export const insightTables = {
  gameInsights: defineTable({
    league,
    gameId: v.string(),
    espnId: v.union(v.string(), v.null()),
    final: v.boolean(),
    fetchedAt: v.number(),
    data: v.union(insight, v.null()),
  }).index("by_league_and_game", ["league", "gameId"]),
};
