import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import * as n from "./native";

const generation = {
  generation: v.id("footballGenerations"),
  season: v.number(),
  key: v.string(),
};
// New native tables deliberately do not reinterpret legacy documents. After a
// deployment each desired season must be refreshed before it becomes visible.
export default defineSchema({
  footballSeasons: defineTable({
    season: v.number(),
    active: v.union(v.id("footballGenerations"), v.null()),
    pending: v.union(v.id("footballGenerations"), v.null()),
  }).index("by_season", ["season"]),
  footballGenerations: defineTable({
    season: v.number(),
    state: v.union(
      v.literal("running"),
      v.literal("failed"),
      v.literal("active"),
      v.literal("retired"),
    ),
    startedAt: v.string(),
    finishedAt: v.union(v.string(), v.null()),
    error: v.union(v.string(), v.null()),
    metadata: v.union(n.seasonMetadata, v.null()),
    expected: v.union(n.counts, v.null()),
    counts: n.counts,
    nextBatch: v.number(),
    availableMetrics: v.array(v.string()),
    sourceFingerprint: v.union(v.string(), v.null()),
  })
    .index("by_season", ["season"])
    .index("by_state", ["state"]),
  footballBatches: defineTable({
    generation: v.id("footballGenerations"),
    batch: v.number(),
    hash: v.string(),
    count: v.number(),
  }).index("by_generation_and_batch", ["generation", "batch"]),
  footballPlayers: defineTable(n.playerRow.extend(generation))
    .index("by_generation_and_key", ["generation", "key"])
    .index("by_playerId_and_generation", ["playerId", "generation"])
    .searchIndex("search_name", {
      searchField: "searchName",
      filterFields: ["generation"],
    }),
  footballPlayerDetails: defineTable(n.detailRow.extend(generation)).index(
    "by_generation_and_key",
    ["generation", "key"],
  ),
  footballTeams: defineTable(n.teamRow.extend(generation)).index("by_generation_and_key", [
    "generation",
    "key",
  ]),
  footballRosters: defineTable(n.rosterRow.extend(generation))
    .index("by_generation_and_key", ["generation", "key"])
    .index("by_generation_and_teamId", ["generation", "teamId"]),
  footballGames: defineTable(n.gameRow.extend(generation)).index("by_generation_and_key", [
    "generation",
    "key",
  ]),
  footballAppearances: defineTable(n.appearanceRow.extend(generation))
    .index("by_generation_and_key", ["generation", "key"])
    .index("by_generation_and_playerId", ["generation", "playerId"])
    .index("by_generation_and_gameId", ["generation", "gameId"]),
  // Private upstream sentinel observations. No public player or team aggregation.
  footballUnattributedPlayerStats: defineTable(n.unattributedRow.extend(generation))
    .index("by_generation_and_key", ["generation", "key"])
    .index("by_generation_and_gameId_and_teamId", ["generation", "gameId", "teamId"]),
  footballGameTeams: defineTable(n.gameTeamRow.extend(generation))
    .index("by_generation_and_key", ["generation", "key"])
    .index("by_generation_and_gameId", ["generation", "gameId"]),
  footballPlays: defineTable(n.playRow.extend(generation))
    .index("by_generation_and_key", ["generation", "key"])
    .index("by_generation_and_gameId_and_ordinal", ["generation", "gameId", "ordinal"]),
  footballStatistics: defineTable(n.statisticRow.extend(generation))
    .index("by_generation_and_key", ["generation", "key"])
    .index("by_generation_and_metric_and_seasonType_and_scopeTeam", [
      "generation",
      "metric",
      "seasonType",
      "scopeTeam",
    ])
    .index("by_generation_and_metric_and_seasonType_and_scopeTeam_and_playerId", [
      "generation",
      "metric",
      "seasonType",
      "scopeTeam",
      "playerId",
    ]),
  footballAggregates: defineTable(n.aggregateRow.extend(generation))
    .index("by_generation_and_key", ["generation", "key"])
    .index("by_generation_and_playerId_and_seasonType_and_scopeTeam", [
      "generation",
      "playerId",
      "seasonType",
      "scopeTeam",
    ]),
  footballNativeAliases: defineTable(n.aliasRow.extend(generation))
    .index("by_generation_and_key", ["generation", "key"])
    .index("by_generation_and_kind_and_alias", ["generation", "kind", "alias"]),
});
