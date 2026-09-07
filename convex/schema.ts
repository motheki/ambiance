import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { draftState, metadata, player } from "./validators";

export default defineSchema({
  boardSnapshots: defineTable({
    metadata,
    status: v.union(v.literal("staging"), v.literal("ready")),
    playerCount: v.number(),
    importedCount: v.number(),
    importedBytes: v.number(),
  }),
  boardPlayers: defineTable({
    snapshotId: v.id("boardSnapshots"),
    ordinal: v.number(),
    playerId: v.string(),
    player,
  })
    .index("by_snapshot_ordinal", ["snapshotId", "ordinal"])
    .index("by_snapshot_player", ["snapshotId", "playerId"]),
  boardHeads: defineTable({
    key: v.literal("current"),
    snapshotId: v.id("boardSnapshots"),
  }).index("by_key", ["key"]),
  drafts: defineTable({
    secretHash: v.string(),
    snapshotId: v.id("boardSnapshots"),
    state: draftState,
    revision: v.number(),
  }).index("by_secret_hash", ["secretHash"]),
});
