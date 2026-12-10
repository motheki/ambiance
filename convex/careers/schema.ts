import { defineTable } from "convex/server";
import { v } from "convex/values";
import { careerLine } from "./model";

export const careerTables = {
  /** On-demand cache of a player's published career record, one document per
   * player. `lines` is empty, and `slug` null, when the league's site has no
   * page that is provably this player's: that answer is kept too, so a player
   * is looked up once per `version` (CAREER_VERSION). */
  playerCareers: defineTable({
    playerId: v.string(),
    version: v.number(),
    fetchedAt: v.number(),
    slug: v.union(v.string(), v.null()),
    lines: v.array(careerLine),
  }).index("by_player", ["playerId"]),
  /** One document: how many career pages were requested in the current
   * window, so page traffic can never become a burst of upstream requests. */
  careerReads: defineTable({ windowStart: v.number(), count: v.number() }),
};
