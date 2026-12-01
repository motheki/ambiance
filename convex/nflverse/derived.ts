/** Rebuildable views derived from a published NFL snapshot: season leaders
 * and percentile peer distributions.
 * Publication schedules `buildSeason` (checkpoint.activate); the backfill
 * operator (scripts/convex/search-backfill.ts --view stats) runs it over
 * already-published seasons. Each write is fenced to the snapshot it read. */
import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import { activeSeason, Snapshot } from "../read";
import { packJson } from "../pack";
import { computeLeaders, leaderMetric } from "./leaders";
import { SPIDER_GROUPS, spiderPeers, type SpiderGroup } from "../../src/lib/football/spider";

export const peerDistribution = v.object({
  group: v.string(),
  players: v.number(),
  distributions: v.record(v.string(), v.array(v.number())),
});

const generation = v.id("footballGenerations");

export const leaderTables = v.array(
  v.object({ seasonType: v.number(), metrics: v.array(leaderMetric) }),
);

export const computeSeasonLeaders = internalQuery({
  args: { season: v.number(), generation },
  returns: v.union(leaderTables, v.null()),
  handler: async (ctx, args) => {
    const ref = await activeSeason(ctx, args.season);
    if (!ref || ref._id !== args.generation) return null;
    return computeLeaders(new Snapshot(ctx, ref));
  },
});

export const computeSeasonPeers = internalQuery({
  args: { season: v.number(), generation },
  returns: v.union(v.array(peerDistribution), v.null()),
  handler: async (ctx, args) => {
    const ref = await activeSeason(ctx, args.season);
    if (!ref || ref._id !== args.generation) return null;
    const players = await new Snapshot(ctx, ref).players();
    return (Object.keys(SPIDER_GROUPS) as SpiderGroup[]).map((group) => {
      const peers = spiderPeers(group, ref.season, players);
      return {
        group,
        players: peers.players,
        distributions: peers.distributions,
      };
    });
  },
});

export const storePeers = internalMutation({
  args: { season: v.number(), generation, groups: v.array(peerDistribution) },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const pointer = await ctx.db
      .query("footballSeasons")
      .withIndex("by_season", (q) => q.eq("season", args.season))
      .unique();
    if (pointer?.active !== args.generation) return false;
    for (const peers of args.groups) {
      const existing = await ctx.db
        .query("footballPeers")
        .withIndex("by_season_and_group", (q) =>
          q.eq("season", args.season).eq("group", peers.group),
        )
        .unique();
      const doc = {
        season: args.season,
        generation: args.generation,
        ...peers,
      };
      if (existing) await ctx.db.replace("footballPeers", existing._id, doc);
      else await ctx.db.insert("footballPeers", doc);
    }
    return true;
  },
});

export const storeLeaders = internalMutation({
  args: { season: v.number(), generation, tables: leaderTables },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const pointer = await ctx.db
      .query("footballSeasons")
      .withIndex("by_season", (q) => q.eq("season", args.season))
      .unique();
    if (pointer?.active !== args.generation) return false;
    for (const { seasonType, metrics } of args.tables) {
      const existing = await ctx.db
        .query("footballLeaders")
        .withIndex("by_season_and_type", (q) =>
          q.eq("season", args.season).eq("seasonType", seasonType),
        )
        .unique();
      const doc = {
        season: args.season,
        generation: args.generation,
        seasonType,
        packed: packJson(metrics),
      };
      if (existing) await ctx.db.replace("footballLeaders", existing._id, doc);
      else await ctx.db.insert("footballLeaders", doc);
    }
    return true;
  },
});

export const activeGeneration = internalQuery({
  args: { season: v.number() },
  returns: v.union(generation, v.null()),
  handler: async (ctx, { season }) =>
    (
      await ctx.db
        .query("footballSeasons")
        .withIndex("by_season", (q) => q.eq("season", season))
        .unique()
    )?.active ?? null,
});

export const buildResult = v.object({
  season: v.number(),
  outcome: v.union(
    v.literal("built"),
    v.literal("planned"),
    v.literal("stale"),
    v.literal("missing"),
  ),
  generation: v.union(v.string(), v.null()),
  leaders: v.number(),
  peers: v.number(),
  ms: v.number(),
});

/** Compute and store a season's derived views. Stale when republished meanwhile. */
export const buildSeason = internalAction({
  args: { season: v.number(), dryRun: v.optional(v.boolean()) },
  returns: buildResult,
  handler: async (ctx, { season, dryRun }) => {
    const started = Date.now();
    const result = {
      season,
      generation: null as string | null,
      leaders: 0,
      peers: 0,
    };
    const active = await ctx.runQuery(internal.nflverse.derived.activeGeneration, { season });
    if (!active)
      return {
        ...result,
        outcome: "missing" as const,
        ms: Date.now() - started,
      };
    result.generation = active;
    const stale = () => ({
      ...result,
      outcome: "stale" as const,
      ms: Date.now() - started,
    });
    const tables = await ctx.runQuery(internal.nflverse.derived.computeSeasonLeaders, {
      season,
      generation: active,
    });
    if (!tables) return stale();
    result.leaders = tables.reduce((n, t) => n + t.metrics.filter((m) => m.rows.length).length, 0);
    const groups = await ctx.runQuery(internal.nflverse.derived.computeSeasonPeers, {
      season,
      generation: active,
    });
    if (!groups) return stale();
    result.peers = groups.filter((g) => g.players > 0).length;
    if (dryRun)
      return {
        ...result,
        outcome: "planned" as const,
        ms: Date.now() - started,
      };
    for (const [ref, args] of [
      [internal.nflverse.derived.storeLeaders, { season, generation: active, tables }],
      [internal.nflverse.derived.storePeers, { season, generation: active, groups }],
    ] as const)
      if (!(await ctx.runMutation(ref as never, args as never))) return stale();
    return { ...result, outcome: "built" as const, ms: Date.now() - started };
  },
});
