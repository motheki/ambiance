import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import * as n from "./native";
import * as c from "./compact";
import { inertReceipt, maintenance } from "./nflverse/bootstrap_proof";
import { cfbTables } from "./cfb/schema";
import { searchTables } from "./search/schema";
import { insightTables } from "./insights/schema";
import { careerTables } from "./careers/schema";
import { profileKind } from "./nflverse/profile_rows";
import {
  sourceCheckpoint,
  sourceRevision,
  REFRESH_WRITER_PROTOCOL,
} from "./nflverse/source_revision";

// Existing control metadata remains readable. There are no legacy active domain
// rows in the approved migration target; never reinterpret an old generation.
export default defineSchema({
  ...cfbTables,
  ...searchTables,
  ...insightTables,
  ...careerTables,
  // One document: every published season and its active snapshot, newest
  // first. Readers that need the latest season or the season list read this
  // instead of every season's control document (nflverse/storage keeps it).
  footballCatalog: defineTable({
    seasons: v.array(
      v.object({
        season: v.number(),
        active: v.id("footballGenerations"),
        // The profile-row format built for `active` (nflverse/profiles). Absent
        // until the build finishes, and again after the next publication.
        profiles: v.optional(v.number()),
      }),
    ),
  }),
  footballSeasons: defineTable({
    season: v.number(),
    active: v.union(v.id("footballGenerations"), v.null()),
    pending: v.union(v.id("footballGenerations"), v.null()),
    storedBytes: v.optional(v.number()),
    reservedBytes: v.optional(v.number()),
    checkpoint: v.optional(sourceCheckpoint),
    checkpointRevision: v.optional(v.number()),
    checkpointBytes: v.optional(v.number()),
    inertReceipt: v.optional(inertReceipt),
  }).index("by_season", ["season"]),
  // Read-only compatibility for historical reservation receipts. Paid refreshes
  // neither consult nor update this table; no financial admission remains.
  footballRefreshLedger: defineTable({
    deployment: v.string(),
    month: v.string(),
    floorBytes: v.number(),
    reservedThrough: v.number(),
    // Optional for existing deployments. Missing lifecycle proof carries until
    // the bounded, quiesced bootstrap certification succeeds.
    lifecycle: v.optional(
      v.object({
        outstandingGenerations: v.number(),
        legacyUntracked: v.boolean(),
      }),
    ),
    bootstrapCertification: v.optional(
      v.object({
        writerProtocol: v.literal(REFRESH_WRITER_PROTOCOL),
        startedAt: v.number(),
        certifiedAt: v.optional(v.number()),
        maintenance: v.optional(maintenance),
      }),
    ),
  }).index("by_deployment", ["deployment"]),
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
    // Historical native counters are receipts, not a modern publication plan.
    inertReceipt: v.optional(inertReceipt),
    pendingSource: v.optional(sourceRevision),
    sourceBaseRevision: v.optional(v.number()),
    sourceBatchCount: v.optional(v.number()),
    refreshLedger: v.optional(v.id("footballRefreshLedger")),
    refreshWorkOpen: v.optional(v.boolean()),
    watchdogJob: v.optional(v.id("_scheduled_functions")),
    cleanupJob: v.optional(v.id("_scheduled_functions")),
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
    data: c.storedData,
    estimatedBytes: v.number(),
  })
    .index("by_season_and_hash", ["season", "hash"])
    .index("by_generation_and_key", ["generation", "key"]),
  // Rebuildable leaderboards of an active snapshot (nflverse/derived.ts).
  footballLeaders: defineTable({
    season: v.number(),
    generation: v.id("footballGenerations"),
    seasonType: v.number(),
    // Every leaderboard of the season type as deflated JSON (see ./pack): read
    // whole, as nflverse/leaders' LeaderMetric[].
    packed: v.bytes(),
  }).index("by_season_and_type", ["season", "seasonType"]),
  // Rebuildable profile rows of an active snapshot: what a player or team page
  // shows of one season, as deflated JSON (see nflverse/profile_rows).
  footballProfiles: defineTable({
    kind: profileKind,
    entityId: v.string(),
    season: v.number(),
    packed: v.bytes(),
  }).index("by_entity", ["kind", "entityId", "season"]),
  // Rebuildable percentile peer distributions of an active snapshot.
  footballPeers: defineTable({
    season: v.number(),
    generation: v.id("footballGenerations"),
    group: v.string(),
    players: v.number(),
    distributions: v.record(v.string(), v.array(v.number())),
  }).index("by_season_and_group", ["season", "group"]),
});
