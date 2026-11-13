import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import {
  activeSeasons,
  playerSeasons,
  resolveId,
  seasonPlayers,
  seasonTeams,
  seasonGames,
  ReadBudget,
} from "./read";
import * as t from "./validators";
import { compactName } from "../src/lib/convex-model";
import { normalizePlayerSearch } from "../src/lib/football/queries";
import { footballId, footballTeamId } from "../src/lib/football/ids";
import { validateNflSeason } from "../src/lib/nflread";
import { relevantMetrics } from "../src/lib/football/position-metrics";
import { sumMetrics } from "./nflverse/model-metrics";
import type { NflPlayer, NflDirectory } from "../src/lib/nfl-types";
import type { Doc } from "./_generated/dataModel";

const seasonArgs = { season: v.optional(v.number()) };
async function selected(ctx: QueryCtx, requested?: number) {
  if (requested !== undefined) validateNflSeason(requested);
  const refs = await activeSeasons(ctx);
  return {
    refs,
    selected: refs.find((r) => r.season === (requested ?? refs[0]?.season)),
  };
}
export const seasons = query({
  args: {},
  returns: v.array(v.number()),
  handler: async (ctx) => (await activeSeasons(ctx)).map((r) => r.season),
});
export const sources = query({
  args: {},
  returns: v.object({
    sources: v.array(t.source),
    updatedAt: v.union(v.string(), v.null()),
  }),
  handler: async (ctx) => {
    const refs = await activeSeasons(ctx);
    const sources = [
      ...new Map(
        refs.flatMap((r) => r.metadata.sources).map((s) => [`${s.url}/${s.retrievedAt}`, s]),
      ).values(),
    ];
    return {
      sources,
      updatedAt:
        refs
          .map((r) => r.metadata.updatedAt)
          .sort()
          .at(-1) ?? null,
    };
  },
});
export const teams = query({
  args: { season: v.number() },
  returns: v.array(t.team),
  handler: async (ctx, args) => {
    const { selected: ref } = await selected(ctx, args.season);
    return ref ? (await seasonTeams(ctx, ref._id)).map((r) => r.team) : [];
  },
});
export const team = query({
  args: { id: v.string(), season: v.number() },
  returns: v.union(t.team, v.null()),
  handler: async (ctx, args) => {
    const id = footballTeamId(args.id),
      { selected: ref } = await selected(ctx, args.season);
    return ref
      ? ((
          await ctx.db
            .query("footballTeams")
            .withIndex("by_generation_and_key", (q) => q.eq("generation", ref._id).eq("key", id))
            .unique()
        )?.team ?? null)
      : null;
  },
});
async function directoryData(
  ctx: QueryCtx,
  requested?: number,
  kind = "games",
): Promise<NflDirectory | null> {
  const { refs, selected: ref } = await selected(ctx, requested);
  if (!ref) return null;
  const budget = new ReadBudget();
  return {
    season: ref.season,
    seasons: refs.map((r) => r.season),
    teams: (await seasonTeams(ctx, ref._id, budget)).map((r) => r.team),
    games: kind === "games" ? (await seasonGames(ctx, ref._id, budget)).map((r) => r.game) : [],
    coverage: ref.metadata.coverage,
    sources: ref.metadata.sources,
  };
}
export const directory = query({
  args: {
    ...seasonArgs,
    kind: v.union(v.literal("games"), v.literal("teams")),
  },
  returns: v.union(t.directory, v.null()),
  handler: (ctx, args) => directoryData(ctx, args.season, args.kind),
});
export const dataset = query({
  args: seasonArgs,
  returns: v.union(t.dataset, v.null()),
  handler: async (ctx, args) => {
    const { refs, selected: ref } = await selected(ctx, args.season);
    if (!ref) return null;
    const budget = new ReadBudget();
    return {
      season: ref.season,
      seasons: refs.map((r) => r.season),
      teams: (await seasonTeams(ctx, ref._id, budget)).map((r) => r.team),
      games: (await seasonGames(ctx, ref._id, budget)).map((r) => r.game),
      coverage: ref.metadata.coverage,
      sources: ref.metadata.sources,
      schemaVersion: 1 as const,
      updatedAt: ref.metadata.updatedAt,
      players: (await seasonPlayers(ctx, ref._id, budget)).map((r) => r.player),
    };
  },
});
export const search = query({
  args: {
    query: v.string(),
    ...seasonArgs,
    team: v.optional(v.string()),
    position: v.optional(v.string()),
    limit: v.optional(v.number()),
    offset: v.optional(v.number()),
  },
  returns: t.searchResult,
  handler: async (ctx, args) => {
    const n = normalizePlayerSearch(args),
      { selected: ref } = await selected(ctx, n.season);
    if (!ref) return { players: [], total: 0, hasMore: false };
    const compact = compactName(n.query);
    const rows = (await seasonPlayers(ctx, ref._id))
      .map((r) => r.player)
      .filter(
        (p) =>
          (!n.team || p.team === n.team) &&
          (!n.position || p.position === n.position) &&
          (!n.query ||
            p.name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().includes(n.query) ||
            (!!compact && compactName(p.name).includes(compact))),
      );
    const match = (p: NflPlayer) =>
      n.query
        ? compactName(p.name) === compact
          ? 0
          : compactName(p.name).startsWith(compact)
            ? 1
            : 2
        : 2;
    const production = (p: NflPlayer) =>
      Math.max(
        (p.passingYards ?? 0) / 25,
        (p.rushingYards ?? 0) / 10,
        (p.receivingYards ?? 0) / 10,
      );
    rows.sort(
      (a, b) =>
        match(a) - match(b) ||
        Number((b.games ?? 0) > 0) - Number((a.games ?? 0) > 0) ||
        production(b) - production(a) ||
        (b.games ?? -1) - (a.games ?? -1) ||
        a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
        a.id.localeCompare(b.id),
    );
    return {
      players: rows.slice(n.offset, n.offset + n.limit),
      total: rows.length,
      hasMore: n.offset + n.limit < rows.length,
    };
  },
});
export const playerProfile = query({
  args: { id: v.string(), ...seasonArgs },
  returns: v.union(t.playerProfile, v.null()),
  handler: async (ctx, args) => {
    footballId(args.id);
    if (args.season !== undefined) validateNflSeason(args.season);
    const refs = await activeSeasons(ctx),
      budget = new ReadBudget();
    let id = args.id,
      history = await playerSeasons(ctx, refs, id, budget);
    if (!history.length) {
      const alias = await resolveId(ctx, refs, "player", id);
      if (!alias) return null;
      id = alias;
      history = await playerSeasons(ctx, refs, id, budget);
    }
    const row = history.find((r) => r.season === args.season) ?? history[0];
    if (!row) return null;
    const ref = refs.find((r) => r._id === row.generation)!;
    const detail = await ctx.db
      .query("footballPlayerDetails")
      .withIndex("by_generation_and_key", (q) => q.eq("generation", ref._id).eq("key", id))
      .unique();
    const appearances = budget.check(
      await ctx.db
        .query("footballAppearances")
        .withIndex("by_generation_and_playerId", (q) =>
          q.eq("generation", ref._id).eq("playerId", id),
        )
        .take(41),
      40,
    );
    const games = (await seasonGames(ctx, ref._id, budget))
      .map((r) => r.game)
      .filter((g) => appearances.some((a) => a.gameId === g.id));
    const gameStats = games.map((g) => ({
      gameId: g.id,
      date: g.date,
      season: g.season,
      metrics: appearances.find((a) => a.gameId === g.id)!.metrics,
    }));
    const aggregates: Doc<"footballAggregates">[] = [];
    for (const p of history) {
      const a = await ctx.db
        .query("footballAggregates")
        .withIndex("by_generation_and_playerId_and_seasonType_and_scopeTeam", (q) =>
          q
            .eq("generation", p.generation)
            .eq("playerId", id)
            .eq("seasonType", 2)
            .eq("scopeTeam", ""),
        )
        .unique();
      if (a) aggregates.push(a);
    }
    budget.check(aggregates, 160);
    return {
      player: row.player,
      ...(args.season !== undefined && args.season !== row.season
        ? { seasonFallback: { requested: args.season, selected: row.season } }
        : {}),
      seasons: history.map((r) => r.season),
      seasonStats: history.map((r) => r.player),
      metrics: detail?.metrics ?? [],
      gameStats,
      games,
      careerMetrics: relevantMetrics(
        sumMetrics(aggregates.map((a) => a.metrics)),
        row.player.position,
      ),
      careerCoverage: "partial" as const,
      coverage: ref.metadata.coverage,
      sources: ref.metadata.sources,
    };
  },
});
export const teamProfile = query({
  args: { id: v.string(), ...seasonArgs },
  returns: v.union(t.teamProfile, v.null()),
  handler: async (ctx, args) => {
    const id = footballTeamId(args.id);
    if (args.season !== undefined) validateNflSeason(args.season);
    const refs = await activeSeasons(ctx),
      budget = new ReadBudget(),
      history: Doc<"footballTeams">[] = [];
    for (const ref of refs) {
      const row = await ctx.db
        .query("footballTeams")
        .withIndex("by_generation_and_key", (q) => q.eq("generation", ref._id).eq("key", id))
        .unique();
      if (row) history.push(row);
    }
    budget.check(history, 160);
    const row = history.find((r) => r.season === args.season) ?? history[0];
    if (!row) return null;
    const ref = refs.find((r) => r._id === row.generation)!;
    const players = budget
      .check(
        await ctx.db
          .query("footballRosters")
          .withIndex("by_generation_and_teamId", (q) =>
            q.eq("generation", ref._id).eq("teamId", id),
          )
          .take(401),
        400,
      )
      .map((r) => r.player);
    return {
      team: row.team,
      season: row.season,
      seasons: history.map((r) => r.season),
      ...(args.season !== undefined && args.season !== row.season
        ? { seasonFallback: { requested: args.season, selected: row.season } }
        : {}),
      rosterStatsScope: "team" as const,
      seasonHistory: history.map((r) => ({
        season: r.season,
        metrics: r.metrics.filter((m) => m.category === "record"),
      })),
      historyCoverage: "partial" as const,
      players,
      games: (await seasonGames(ctx, ref._id, budget))
        .map((r) => r.game)
        .filter((g) => g.homeTeam === id || g.awayTeam === id),
      metrics: row.metrics,
      coverage: ref.metadata.coverage,
      sources: ref.metadata.sources,
    };
  },
});
export const gameProfile = query({
  args: { id: v.string() },
  returns: v.union(t.gameProfile, v.null()),
  handler: async (ctx, args) => {
    footballId(args.id);
    const refs = await activeSeasons(ctx),
      budget = new ReadBudget();
    async function lookup(id: string) {
      for (const ref of refs) {
        if (/^\d{4}_/.test(id) && +id.slice(0, 4) !== ref.season) continue;
        const row = await ctx.db
          .query("footballGames")
          .withIndex("by_generation_and_key", (q) => q.eq("generation", ref._id).eq("key", id))
          .unique();
        if (row) return { row, ref };
      }
      return null;
    }
    let found = await lookup(args.id);
    if (!found) {
      const id = await resolveId(ctx, refs, "game", args.id);
      if (id) found = await lookup(id);
    }
    if (!found) return null;
    const { ref, row } = found;
    const stats = budget.check(
      await ctx.db
        .query("footballAppearances")
        .withIndex("by_generation_and_gameId", (q) =>
          q.eq("generation", ref._id).eq("gameId", row.gameId),
        )
        .take(201),
      200,
    );
    const teamStats = budget.check(
      await ctx.db
        .query("footballGameTeams")
        .withIndex("by_generation_and_gameId", (q) =>
          q.eq("generation", ref._id).eq("gameId", row.gameId),
        )
        .take(3),
      2,
    );
    const plays = budget.check(
      await ctx.db
        .query("footballPlays")
        .withIndex("by_generation_and_gameId_and_ordinal", (q) =>
          q.eq("generation", ref._id).eq("gameId", row.gameId),
        )
        .take(1001),
      1000,
    );
    return {
      game: row.game,
      teams: (await seasonTeams(ctx, ref._id, budget))
        .map((r) => r.team)
        .filter((t) => t.id === row.game.homeTeam || t.id === row.game.awayTeam),
      playerStats: stats.map((s) => ({ player: s.player, metrics: s.metrics })),
      teamStats: teamStats.map((s) => ({
        teamId: s.teamId,
        metrics: s.metrics,
      })),
      plays: plays.map((p) => p.play),
      sources: ref.metadata.sources,
    };
  },
});
