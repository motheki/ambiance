import { internalMutation, internalQuery } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { gunzipSync } from "fflate";
import { source } from "./validators";

const viewInput = v.object({
  key: v.string(),
  data: v.bytes(),
  rawBytes: v.number(),
  sha256: v.string(),
});
const aliasInput = v.object({
  kind: v.union(v.literal("player"), v.literal("game")),
  alias: v.string(),
  target: v.string(),
});
const nameInput = v.object({ playerId: v.string(), searchName: v.string() });
const batchArgs = {
  publication: v.string(),
  batch: v.number(),
  sha256: v.string(),
};
function timestamp(value: string) {
  const parsed = Date.parse(
    value.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"),
  );
  if (!Number.isFinite(parsed)) throw new ConvexError("INVALID_TIMESTAMP");
  return parsed;
}
function checkPublication(publication: string) {
  if (!/^[a-f0-9]{24}-convex-v\d+$/.test(publication))
    throw new ConvexError("INVALID_PUBLICATION");
}
const tableValidator = v.union(
  v.literal("views"),
  v.literal("names"),
  v.literal("aliases"),
);
export const put = internalMutation({
  args: {
    ...batchArgs,
    rows: v.union(
      v.object({ table: v.literal("views"), items: v.array(viewInput) }),
      v.object({ table: v.literal("names"), items: v.array(nameInput) }),
      v.object({ table: v.literal("aliases"), items: v.array(aliasInput) }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, args) => {
    checkPublication(args.publication);
    if (
      args.rows.items.length > 200 ||
      args.batch < 0 ||
      !Number.isInteger(args.batch) ||
      !/^[a-f0-9]{64}$/.test(args.sha256)
    )
      throw new ConvexError("INVALID_BATCH");
    const prior = await ctx.db
      .query("footballImportBatches")
      .withIndex("by_publication_and_table_and_batch", (q) =>
        q
          .eq("publication", args.publication)
          .eq("table", args.rows.table)
          .eq("batch", args.batch),
      )
      .unique();
    if (prior) {
      if (prior.sha256 !== args.sha256) throw new ConvexError("BATCH_CHANGED");
      return prior.count;
    }
    const active = await ctx.db
      .query("footballPublications")
      .withIndex("by_key", (q) => q.eq("key", "active"))
      .unique();
    if (active?.publication === args.publication)
      throw new ConvexError("PUBLICATION_IS_IMMUTABLE");
    if (args.rows.table === "views") {
      let bytes = 0;
      for (const row of args.rows.items) {
        bytes += row.data.byteLength;
        if (
          row.data.byteLength > 900_000 ||
          bytes > 4 * 1024 * 1024 ||
          row.rawBytes > 8 * 1024 * 1024 ||
          row.rawBytes < 0 ||
          !Number.isInteger(row.rawBytes) ||
          !/^[a-f0-9]{64}$/.test(row.sha256) ||
          !/^(seasons$|(?:players|teams|games|teamSeasons|history|player|team|game|statistics|metricSeasons)\/[a-zA-Z0-9_/-]+$)/.test(
            row.key,
          )
        )
          throw new ConvexError("INVALID_VIEW");
        const data = new Uint8Array(row.data);
        if (
          data.length < 18 ||
          new DataView(row.data).getUint32(data.length - 4, true) !==
            row.rawBytes
        )
          throw new ConvexError("INVALID_COMPRESSED_SIZE");
        // Validate compressed content before it can become the active publication.
        const digest = await crypto.subtle.digest("SHA-256", row.data);
        const actualHash = [...new Uint8Array(digest)]
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        if (actualHash !== row.sha256)
          throw new ConvexError("VIEW_HASH_MISMATCH");
        if (gunzipSync(data).length !== row.rawBytes)
          throw new ConvexError("INVALID_VIEW");
        const existing = await ctx.db
          .query("footballViews")
          .withIndex("by_publication_and_key", (q) =>
            q.eq("publication", args.publication).eq("key", row.key),
          )
          .unique();
        if (existing) throw new ConvexError("DUPLICATE_VIEW");
        await ctx.db.insert("footballViews", {
          publication: args.publication,
          ...row,
        });
      }
    } else if (args.rows.table === "names") {
      for (const row of args.rows.items)
        await ctx.db.insert("footballNames", {
          publication: args.publication,
          ...row,
        });
    } else
      for (const row of args.rows.items)
        await ctx.db.insert("footballAliases", {
          publication: args.publication,
          ...row,
        });
    await ctx.db.insert("footballImportBatches", {
      publication: args.publication,
      table: args.rows.table,
      batch: args.batch,
      sha256: args.sha256,
      count: args.rows.items.length,
    });
    return args.rows.items.length;
  },
});
export const progress = internalQuery({
  args: { publication: v.string(), table: tableValidator },
  returns: v.array(
    v.object({ batch: v.number(), sha256: v.string(), count: v.number() }),
  ),
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("footballImportBatches")
      .withIndex("by_publication_and_table_and_batch", (q) =>
        q.eq("publication", args.publication).eq("table", args.table),
      )
      .take(8001);
    if (rows.length > 8000) throw new ConvexError("IMPORT_LIMIT");
    return rows.map(({ batch, sha256, count }) => ({ batch, sha256, count }));
  },
});
export const uploadUrl = internalMutation({
  args: {},
  returns: v.string(),
  handler: (ctx) => ctx.storage.generateUploadUrl(),
});
export const archive = internalMutation({
  args: {
    publication: v.string(),
    part: v.number(),
    storageId: v.id("_storage"),
    sha256: v.string(),
    bytes: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    checkPublication(args.publication);
    const file = await ctx.db.system.get("_storage", args.storageId);
    if (!file || file.size !== args.bytes || file.sha256 !== args.sha256)
      throw new ConvexError("ARCHIVE_HASH_MISMATCH");
    const existing = await ctx.db
      .query("footballArchives")
      .withIndex("by_publication_and_part", (q) =>
        q.eq("publication", args.publication).eq("part", args.part),
      )
      .unique();
    if (existing) {
      if (existing.sha256 !== args.sha256)
        throw new ConvexError("ARCHIVE_CHANGED");
      return null;
    }
    await ctx.db.insert("footballArchives", args);
    return null;
  },
});
export const archives = internalQuery({
  args: { publication: v.string() },
  returns: v.array(
    v.object({ part: v.number(), sha256: v.string(), bytes: v.number() }),
  ),
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("footballArchives")
      .withIndex("by_publication_and_part", (q) =>
        q.eq("publication", args.publication),
      )
      .take(1001);
    if (rows.length > 1000) throw new ConvexError("ARCHIVE_LIMIT");
    return rows.map(({ part, sha256, bytes }) => ({ part, sha256, bytes }));
  },
});
export const publish = internalMutation({
  args: {
    publication: v.string(),
    sources: v.array(source),
    updatedAt: v.union(v.string(), v.null()),
    snapshotSha256: v.string(),
    expected: v.object({
      views: v.number(),
      names: v.number(),
      aliases: v.number(),
    }),
    sourceCounts: v.record(v.string(), v.number()),
    archiveParts: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    checkPublication(args.publication);
    const counts: Record<string, number> = {};
    for (const table of ["views", "names", "aliases"] as const) {
      const batches = await ctx.db
        .query("footballImportBatches")
        .withIndex("by_publication_and_table_and_batch", (q) =>
          q.eq("publication", args.publication).eq("table", table),
        )
        .take(8001);
      if (batches.length > 8000 || batches.some((b, i) => b.batch !== i))
        throw new ConvexError("MISSING_BATCH");
      counts[table] = batches.reduce((n, b) => n + b.count, 0);
      if (counts[table] !== args.expected[table] || !counts[table])
        throw new ConvexError("COUNT_MISMATCH");
    }
    const archives = await ctx.db
      .query("footballArchives")
      .withIndex("by_publication_and_part", (q) =>
        q.eq("publication", args.publication),
      )
      .take(1001);
    if (
      archives.length !== args.archiveParts ||
      archives.some((a, i) => a.part !== i)
    )
      throw new ConvexError("MISSING_ARCHIVE");
    const seasons = await ctx.db
      .query("footballViews")
      .withIndex("by_publication_and_key", (q) =>
        q.eq("publication", args.publication).eq("key", "seasons"),
      )
      .unique();
    if (!seasons) throw new ConvexError("MISSING_SEASONS");
    const active = await ctx.db
      .query("footballPublications")
      .withIndex("by_key", (q) => q.eq("key", "active"))
      .unique();
    if (
      active?.updatedAt &&
      args.updatedAt &&
      timestamp(active.updatedAt) > timestamp(args.updatedAt)
    )
      throw new ConvexError("STALE_PUBLICATION");
    const next = {
      key: "active",
      publication: args.publication,
      sources: args.sources,
      updatedAt: args.updatedAt,
      snapshotSha256: args.snapshotSha256,
      counts: { ...counts, ...args.sourceCounts },
    };
    if (active) await ctx.db.replace("footballPublications", active._id, next);
    else await ctx.db.insert("footballPublications", next);
    return null;
  },
});

export const active = internalQuery({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) =>
    (
      await ctx.db
        .query("footballPublications")
        .withIndex("by_key", (q) => q.eq("key", "active"))
        .unique()
    )?.publication ?? null,
});
/** Garbage collection is explicit and cannot delete the active data or raw archives. */
export const prune = internalMutation({
  args: { publication: v.string() },
  returns: v.number(),
  handler: async (ctx, args) => {
    const active = await ctx.db
      .query("footballPublications")
      .withIndex("by_key", (q) => q.eq("key", "active"))
      .unique();
    if (!active || active.publication === args.publication)
      throw new ConvexError("CANNOT_PRUNE_ACTIVE");
    // Small batches keep bytes read/written and document count bounded.
    let deleted = 0,
      bytes = 0;
    for await (const row of ctx.db
      .query("footballViews")
      .withIndex("by_publication_and_key", (q) =>
        q.eq("publication", args.publication),
      )) {
      bytes += row.data.byteLength;
      await ctx.db.delete("footballViews", row._id);
      deleted++;
      if (deleted >= 100 || bytes >= 4 * 1024 * 1024) break;
    }
    if (deleted) return deleted;
    const names = await ctx.db
      .query("footballNames")
      .withIndex("by_publication", (q) => q.eq("publication", args.publication))
      .take(200);
    if (names.length) {
      for (const row of names) await ctx.db.delete("footballNames", row._id);
      return names.length;
    }
    const aliases = await ctx.db
      .query("footballAliases")
      .withIndex("by_publication_and_kind_and_alias", (q) =>
        q.eq("publication", args.publication),
      )
      .take(200);
    if (aliases.length) {
      for (const row of aliases)
        await ctx.db.delete("footballAliases", row._id);
      return aliases.length;
    }
    const batches = await ctx.db
      .query("footballImportBatches")
      .withIndex("by_publication_and_table_and_batch", (q) =>
        q.eq("publication", args.publication),
      )
      .take(200);
    for (const row of batches)
      await ctx.db.delete("footballImportBatches", row._id);
    return batches.length;
  },
});
