import { defineTable } from "convex/server";
import { v } from "convex/values";
import { league } from "./model";

/** On-demand cache of ESPN game insights, one document per game. The insight
 * rests as deflated JSON in `packed` (see ../pack): a chart of up to 400 plays
 * is only ever read whole. `packed` is null when ESPN holds nothing for the
 * game; `final` records whether the game had finished when it was read, so a
 * game read before it ended is read again. */
export const insightTables = {
  gameInsights: defineTable({
    league,
    gameId: v.string(),
    espnId: v.union(v.string(), v.null()),
    final: v.boolean(),
    fetchedAt: v.number(),
    packed: v.union(v.bytes(), v.null()),
    /** When a page last asked for this stale document to be read again; set
     * until the read lands, so one refresh is queued at a time. */
    refreshRequestedAt: v.optional(v.number()),
  }).index("by_league_and_game", ["league", "gameId"]),
};
