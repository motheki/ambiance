import { v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx } from "../_generated/server";
import schema from "../schema";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import * as n from "../native";

export const status = internalQuery({
  args: { season: v.number() },
  returns: v.object({
    active: v.union(v.id("footballGenerations"), v.null()),
    latest: v.union(schema.doc("footballGenerations"), v.null()),
  }),
  handler: async (ctx, { season }) => {
    const pointer = await ctx.db
      .query("footballSeasons")
      .withIndex("by_season", (q) => q.eq("season", season))
      .unique();
    const latest = await ctx.db
      .query("footballGenerations")
      .withIndex("by_season", (q) => q.eq("season", season))
      .order("desc")
      .first();
    return { active: pointer?.active ?? null, latest };
  },
});
const token = { generation: v.id("footballGenerations") };
async function writable(ctx: MutationCtx, id: Id<"footballGenerations">) {
  const run = await ctx.db.get(id);
  if (!run || run.state !== "running") throw new Error("GENERATION_NOT_WRITABLE");
  const pointer = await ctx.db
    .query("footballSeasons")
    .withIndex("by_season", (q) => q.eq("season", run.season))
    .unique();
  if (pointer?.pending !== id) throw new Error("SUPERSEDED_GENERATION");
  return { run, pointer };
}
export const begin = internalMutation({
  args: { season: v.number() },
  returns: v.id("footballGenerations"),
  handler: async (ctx, { season }) => {
    if (!Number.isInteger(season) || season < 1920 || season > new Date().getUTCFullYear())
      throw new Error("INVALID_SEASON");
    const pointer = await ctx.db
      .query("footballSeasons")
      .withIndex("by_season", (q) => q.eq("season", season))
      .unique();
    if (
      !pointer &&
      (await ctx.db.query("footballSeasons").withIndex("by_season").take(n.MAX_SEASONS)).length >=
        n.MAX_SEASONS
    )
      throw new Error("SEASON_LIMIT");
    const generation = await ctx.db.insert("footballGenerations", {
      season,
      state: "running",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
      metadata: null,
      expected: null,
      counts: n.emptyCounts(),
      nextBatch: 0,
      availableMetrics: [],
      sourceFingerprint: null,
    });
    if (pointer) {
      if (pointer.pending) {
        await ctx.db.patch(pointer.pending, {
          state: "failed",
          error: "Superseded by a newer request",
          finishedAt: new Date().toISOString(),
        });
        await ctx.scheduler.runAfter(0, internal.nflverse.storage.cleanup, {
          generation: pointer.pending,
        });
      }
      await ctx.db.patch(pointer._id, { pending: generation });
    } else
      await ctx.db.insert("footballSeasons", {
        season,
        active: null,
        pending: generation,
      });
    // Actions have a finite runtime. Also retire a crashed/terminated invocation
    // that never reached its catch block; completed generations are unaffected.
    await ctx.scheduler.runAfter(15 * 60 * 1000, internal.nflverse.storage.fail, {
      generation,
      error: "Refresh did not complete within 15 minutes",
    });
    return generation;
  },
});
export const plan = internalMutation({
  args: {
    ...token,
    metadata: n.seasonMetadata,
    expected: n.counts,
    availableMetrics: v.array(v.string()),
    sourceFingerprint: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { run } = await writable(ctx, args.generation);
    const values = Object.values(args.expected);
    if (
      run.expected ||
      args.metadata.season !== run.season ||
      !Number.isFinite(Date.parse(args.metadata.updatedAt)) ||
      !args.metadata.sources.length ||
      args.metadata.sources.length > 32 ||
      args.metadata.sources.some(
        (s) =>
          !Number.isFinite(Date.parse(s.retrievedAt)) ||
          !Number.isSafeInteger(s.rows) ||
          s.rows < 0 ||
          !/^https:\/\//.test(s.url),
      ) ||
      args.metadata.coverage.length > 3 ||
      n.bytes(args.metadata) > 32_000 ||
      !/^[a-f0-9]{64}$/.test(args.sourceFingerprint) ||
      args.availableMetrics.length > 256 ||
      values.some((x) => !Number.isSafeInteger(x) || x < 0) ||
      values.reduce((a, b) => a + b, 0) > n.MAX_ROWS ||
      (!args.expected.players && !args.expected.games) ||
      args.expected.players > 4000 ||
      args.expected.games > 600 ||
      args.expected.teams > 64 ||
      args.expected.details !== args.expected.players ||
      (args.metadata.unattributedPlayerStats ?? 0) !== (args.expected.unattributed ?? 0)
    )
      throw new Error("INVALID_GENERATION_PLAN");
    await ctx.db.patch(args.generation, {
      metadata: args.metadata,
      expected: args.expected,
      availableMetrics: args.availableMetrics,
      sourceFingerprint: args.sourceFingerprint,
    });
    return null;
  },
});
function finite(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(finite);
  if (value && typeof value === "object") return Object.values(value).every(finite);
  return true;
}
export const put = internalMutation({
  args: { ...token, batch: v.number(), rows: v.array(n.rows) },
  returns: v.number(),
  handler: async (ctx, args) => {
    const { run } = await writable(ctx, args.generation);
    if (
      !run.expected ||
      !Number.isSafeInteger(args.batch) ||
      args.batch < 0 ||
      !args.rows.length ||
      args.rows.length > n.BATCH_ROWS ||
      n.bytes(args.rows) > n.BATCH_BYTES ||
      !finite(args.rows)
    )
      throw new Error("INVALID_BATCH");
    const hash = await n.digest(args.rows);
    const previous = await ctx.db
      .query("footballBatches")
      .withIndex("by_generation_and_batch", (q) =>
        q.eq("generation", args.generation).eq("batch", args.batch),
      )
      .unique();
    if (previous) {
      if (previous.hash !== hash) throw new Error("BATCH_CHANGED");
      return previous.count;
    }
    if (args.batch !== run.nextBatch) throw new Error("BATCH_OUT_OF_ORDER");
    const counts = { ...n.emptyCounts(), ...run.counts };
    for (const row of args.rows) {
      if (n.bytes(row) > n.DOCUMENT_BYTES) throw new Error("DOCUMENT_TOO_LARGE");
      const key = n.rowKey(row),
        base = { key, generation: args.generation, season: run.season };
      const table = n.tableFor[row.kind];
      if (
        await ctx.db
          .query(table)
          .withIndex("by_generation_and_key", (q) =>
            q.eq("generation", args.generation).eq("key", key),
          )
          .unique()
      )
        throw new Error("DUPLICATE_NATIVE_ROW");
      if (
        "player" in row.data &&
        (row.data.player.season !== run.season || row.data.player.id !== row.data.playerId)
      )
        throw new Error("PLAYER_SEASON_MISMATCH");
      if (
        row.kind === "games" &&
        (row.data.game.season !== run.season || row.data.game.id !== row.data.gameId)
      )
        throw new Error("GAME_SEASON_MISMATCH");
      if (row.kind === "statistics" && row.data.season !== run.season)
        throw new Error("STATISTIC_SEASON_MISMATCH");
      if (++counts[row.kind] > (run.expected[row.kind] ?? 0)) throw new Error("COUNT_EXCEEDED");
      switch (row.kind) {
        case "players":
          await ctx.db.insert("footballPlayers", { ...row.data, ...base });
          break;
        case "details":
          await ctx.db.insert("footballPlayerDetails", {
            ...row.data,
            ...base,
          });
          break;
        case "teams":
          await ctx.db.insert("footballTeams", { ...row.data, ...base });
          break;
        case "rosters":
          await ctx.db.insert("footballRosters", { ...row.data, ...base });
          break;
        case "games":
          await ctx.db.insert("footballGames", { ...row.data, ...base });
          break;
        case "appearances":
          await ctx.db.insert("footballAppearances", { ...row.data, ...base });
          break;
        case "unattributed": {
          const game = await ctx.db
            .query("footballGames")
            .withIndex("by_generation_and_key", (q) =>
              q.eq("generation", args.generation).eq("key", row.data.gameId),
            )
            .unique();
          if (
            !Number.isSafeInteger(row.data.sourceRowOrdinal) ||
            row.data.sourceRowOrdinal < 0 ||
            !game ||
            ![game.game.homeTeam, game.game.awayTeam].includes(row.data.teamId)
          )
            throw new Error("INVALID_UNATTRIBUTED_ROW");
          await ctx.db.insert("footballUnattributedPlayerStats", {
            ...row.data,
            ...base,
          });
          break;
        }
        case "gameTeams":
          await ctx.db.insert("footballGameTeams", { ...row.data, ...base });
          break;
        case "plays":
          await ctx.db.insert("footballPlays", { ...row.data, ...base });
          break;
        case "statistics":
          await ctx.db.insert("footballStatistics", { ...row.data, ...base });
          break;
        case "aggregates":
          await ctx.db.insert("footballAggregates", { ...row.data, ...base });
          break;
        case "aliases":
          await ctx.db.insert("footballNativeAliases", {
            ...row.data,
            ...base,
          });
          break;
      }
    }
    await ctx.db.insert("footballBatches", {
      generation: args.generation,
      batch: args.batch,
      hash,
      count: args.rows.length,
    });
    await ctx.db.patch(args.generation, {
      counts,
      nextBatch: run.nextBatch + 1,
    });
    return args.rows.length;
  },
});
export const activate = internalMutation({
  args: token,
  returns: v.null(),
  handler: async (ctx, { generation }) => {
    const current = await ctx.db.get(generation);
    if (current?.state === "active") return null;
    const { run, pointer } = await writable(ctx, generation);
    if (
      !run.expected ||
      !run.metadata ||
      Object.keys(n.emptyCounts()).some(
        (k) => (run.counts[k as keyof n.Counts] ?? 0) !== (run.expected![k as keyof n.Counts] ?? 0),
      )
    )
      throw new Error("INCOMPLETE_GENERATION");
    if (pointer.active) {
      const old = await ctx.db.get(pointer.active);
      if (old?.metadata && Date.parse(old.metadata.updatedAt) > Date.parse(run.metadata.updatedAt))
        throw new Error("STALE_SOURCE");
      await ctx.db.patch(pointer.active, { state: "retired" });
      await ctx.scheduler.runAfter(0, internal.nflverse.storage.cleanup, {
        generation: pointer.active,
      });
    }
    await ctx.db.patch(generation, {
      state: "active",
      finishedAt: new Date().toISOString(),
    });
    await ctx.db.patch(pointer._id, { active: generation, pending: null });
    return null;
  },
});
export const fail = internalMutation({
  args: { ...token, error: v.string() },
  returns: v.null(),
  handler: async (ctx, { generation, error }) => {
    const run = await ctx.db.get(generation);
    if (!run || run.state !== "running") return null;
    await ctx.db.patch(generation, {
      state: "failed",
      finishedAt: new Date().toISOString(),
      error: error.slice(0, 1000),
    });
    const pointer = await ctx.db
      .query("footballSeasons")
      .withIndex("by_season", (q) => q.eq("season", run.season))
      .unique();
    if (pointer?.pending === generation) await ctx.db.patch(pointer._id, { pending: null });
    await ctx.scheduler.runAfter(0, internal.nflverse.storage.cleanup, {
      generation,
    });
    return null;
  },
});
export const cleanup = internalMutation({
  args: token,
  returns: v.boolean(),
  handler: async (ctx, { generation }) => {
    const run = await ctx.db.get(generation);
    if (!run || !["failed", "retired"].includes(run.state))
      throw new Error("CANNOT_CLEAN_ACTIVE_GENERATION");
    const pointer = await ctx.db
      .query("footballSeasons")
      .withIndex("by_season", (q) => q.eq("season", run.season))
      .unique();
    if (pointer?.active === generation || pointer?.pending === generation)
      throw new Error("CANNOT_CLEAN_ACTIVE_GENERATION");
    for (const table of Object.values(n.tableFor)) {
      let removed = 0,
        bytes = 0;
      // Read lazily: take(400) could exceed read limits for maximum-size docs.
      // Actual stored size includes the generation, key and system fields.
      for await (const doc of ctx.db
        .query(table)
        .withIndex("by_generation_and_key", (q) => q.eq("generation", generation))) {
        const size = n.bytes(doc);
        if (removed && bytes + size > n.BATCH_BYTES) break;
        await ctx.db.delete(doc._id);
        bytes += size;
        if (++removed >= n.BATCH_ROWS) break;
      }
      if (removed) {
        await ctx.scheduler.runAfter(0, internal.nflverse.storage.cleanup, {
          generation,
        });
        return false;
      }
    }
    const batches = await ctx.db
      .query("footballBatches")
      .withIndex("by_generation_and_batch", (q) => q.eq("generation", generation))
      .take(100);
    for (const batch of batches) await ctx.db.delete(batch._id);
    if (batches.length)
      await ctx.scheduler.runAfter(0, internal.nflverse.storage.cleanup, {
        generation,
      });
    return !batches.length;
  },
});
