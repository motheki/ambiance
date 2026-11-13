import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import * as n from "./native";
import * as c from "./compact";

// Existing control metadata remains readable. There are no legacy active domain
// rows in the approved migration target; never reinterpret an old generation.
export default defineSchema({
  footballSeasons: defineTable({
    season: v.number(),
    active: v.union(v.id("footballGenerations"), v.null()),
    pending: v.union(v.id("footballGenerations"), v.null()),
    storedBytes: v.optional(v.number()),
    reservedBytes: v.optional(v.number()),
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
    root: v.optional(v.union(v.string(), v.null())),
    leaseUntil: v.optional(v.number()),
    cursorSecret: v.optional(v.string()),
    estimate: v.optional(c.estimate),
    controlBytes: v.optional(v.number()),
    writtenObjects: v.optional(v.number()),
    retiredObjects: v.optional(v.number()),
    writtenBytes: v.optional(v.number()),
    gcPage: v.optional(v.number()),
    gcOffset: v.optional(v.number()),
    gcDone: v.optional(v.boolean()),
  }).index("by_season", ["season"]),
  footballBatches: defineTable({
    generation: v.id("footballGenerations"),
    batch: v.number(),
    hash: v.string(),
    count: v.number(),
    created: v.optional(v.array(c.entry)),
    retired: v.optional(v.array(c.entry)),
  }).index("by_generation_and_batch", ["generation", "batch"]),
  footballContent: defineTable({
    season: v.number(),
    generation: v.id("footballGenerations"),
    key: v.string(),
    hash: v.string(),
    data: c.data,
    estimatedBytes: v.number(),
  })
    .index("by_season_and_hash", ["season", "hash"])
    .index("by_generation_and_key", ["generation", "key"]),
});
