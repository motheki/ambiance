import { defineTable } from "convex/server";
import { v } from "convex/values";
import { contribution, kind, league } from "./model";

/** Cross-season typeahead. Spread into the root schema; owned by convex/search/.
 *
 * `searchEntries` holds one document per entity with its per-season
 * contributions. `searchKeys` denormalizes the display fields under every
 * two-character name-token prefix, ordered by prominence, so a suggestion is
 * answered from index ranges without reading entries. `searchMembers` records
 * which entities each (league, season, shard) contributed at its last sync, so
 * a republished season can retire entities it no longer contains. */
export const searchTables = {
  searchEntries: defineTable({
    league,
    kind,
    entityId: v.string(),
    name: v.string(),
    aliases: v.array(v.string()),
    text: v.string(),
    detail: v.string(),
    image: v.union(v.string(), v.null()),
    first: v.number(),
    last: v.number(),
    score: v.number(),
    seasons: v.array(contribution),
    /** SEARCH_MODEL_VERSION that derived the display fields. */
    version: v.number(),
  })
    .index("by_entity", ["league", "kind", "entityId"])
    .searchIndex("search_text", {
      searchField: "text",
      filterFields: ["league"],
    }),
  searchKeys: defineTable({
    league,
    key: v.string(),
    score: v.number(),
    entry: v.id("searchEntries"),
    kind,
    entityId: v.string(),
    name: v.string(),
    aliases: v.array(v.string()),
    detail: v.string(),
    image: v.union(v.string(), v.null()),
  })
    .index("by_league_key_score", ["league", "key", "score"])
    .index("by_entry", ["entry"]),
  searchMembers: defineTable({
    league,
    season: v.number(),
    shard: v.number(),
    members: v.array(v.string()),
  }).index("by_league_season_shard", ["league", "season", "shard"]),
};
