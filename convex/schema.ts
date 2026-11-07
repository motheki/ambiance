import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { source } from "./validators";

// Immutable bounded read models keep analytical data out of document indexes.
// Public queries expose only the active publication's projected football data.
export default defineSchema({
  footballPublications: defineTable({
    key: v.string(),
    publication: v.string(),
    sources: v.array(source),
    updatedAt: v.union(v.string(), v.null()),
    counts: v.record(v.string(), v.number()),
    snapshotSha256: v.string(),
  }).index("by_key", ["key"]),
  footballViews: defineTable({
    publication: v.string(),
    key: v.string(),
    data: v.bytes(),
    rawBytes: v.number(),
    sha256: v.string(),
  }).index("by_publication_and_key", ["publication", "key"]),
  footballNames: defineTable({
    publication: v.string(),
    playerId: v.string(),
    searchName: v.string(),
  })
    .index("by_publication", ["publication"])
    .searchIndex("search_name", {
      searchField: "searchName",
      filterFields: ["publication"],
    }),
  footballAliases: defineTable({
    publication: v.string(),
    kind: v.union(v.literal("player"), v.literal("game")),
    alias: v.string(),
    target: v.string(),
  }).index("by_publication_and_kind_and_alias", [
    "publication",
    "kind",
    "alias",
  ]),
  // No public function exposes raw archives or upload capabilities.
  footballArchives: defineTable({
    publication: v.string(),
    part: v.number(),
    storageId: v.id("_storage"),
    sha256: v.string(),
    bytes: v.number(),
  }).index("by_publication_and_part", ["publication", "part"]),
  footballImportBatches: defineTable({
    publication: v.string(),
    table: v.string(),
    batch: v.number(),
    sha256: v.string(),
    count: v.number(),
  }).index("by_publication_and_table_and_batch", [
    "publication",
    "table",
    "batch",
  ]),
});
