import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import { publication, resolveId, view } from "./read";
import * as t from "./validators";
import type {
  NflPlayer,
  NflTeam,
  NflGame,
  NflDirectory,
  GameProfile,
  TeamProfile,
} from "../src/lib/nfl-types";
import {
  compactName,
  type SeasonView,
  type PlayerHistoryView,
  type PlayerDetailView,
} from "../src/lib/convex-model";
import { normalizePlayerSearch } from "../src/lib/football/queries";
import { footballId, footballTeamId } from "../src/lib/football/ids";
import { validateNflSeason } from "../src/lib/nflread";
import { relevantMetrics } from "../src/lib/football/position-metrics";

const seasonArgs = { season: v.optional(v.number()) };
async function selected(ctx: QueryCtx, requested?: number) {
  if (requested !== undefined) validateNflSeason(requested);
  const active = await publication(ctx);
  const seasons =
    (await view<SeasonView[]>(ctx, active.publication, "seasons")) ?? [];
  return {
    active,
    seasons,
    selected: seasons.find(
      (s) => s.season === (requested ?? seasons[0]?.season),
    ),
  };
}
export const seasons = query({
  args: {},
  returns: v.array(v.number()),
  handler: async (ctx) => (await selected(ctx)).seasons.map((s) => s.season),
});
export const sources = query({
  args: {},
  returns: v.object({
    sources: v.array(t.source),
    updatedAt: v.union(v.string(), v.null()),
  }),
  handler: async (ctx) => {
    const p = await publication(ctx);
    return { sources: p.sources, updatedAt: p.updatedAt };
  },
});
export const teams = query({
  args: { season: v.number() },
  returns: v.array(t.team),
  handler: async (ctx, args) => {
    const p = await selected(ctx, args.season);
    return p.selected
      ? ((await view<NflTeam[]>(
          ctx,
          p.active.publication,
          `teams/${args.season}`,
        )) ?? [])
      : [];
  },
});
export const team = query({
  args: { id: v.string(), season: v.number() },
  returns: v.union(t.team, v.null()),
  handler: async (ctx, args) => {
    footballTeamId(args.id);
    const p = await selected(ctx, args.season);
    return p.selected
      ? ((
          await view<NflTeam[]>(
            ctx,
            p.active.publication,
            `teams/${args.season}`,
          )
        )?.find((t) => t.id === args.id) ?? null)
      : null;
  },
});
async function directoryData(
  ctx: QueryCtx,
  requested?: number,
  kind = "games",
): Promise<NflDirectory | null> {
  const p = await selected(ctx, requested);
  if (!p.selected) return null;
  const season = p.selected.season;
  return {
    season,
    seasons: p.seasons.map((s) => s.season),
    teams:
      (await view<NflTeam[]>(ctx, p.active.publication, `teams/${season}`)) ??
      [],
    games:
      kind === "games"
        ? ((await view<NflGame[]>(
            ctx,
            p.active.publication,
            `games/${season}`,
          )) ?? [])
        : [],
    coverage: p.selected.coverage,
    sources: p.selected.sources,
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
    const p = await selected(ctx, args.season);
    if (!p.selected) return null;
    const d = await directoryData(ctx, args.season);
    return {
      ...d!,
      schemaVersion: 1 as const,
      updatedAt: p.selected.updatedAt,
      players:
        (await view<NflPlayer[]>(
          ctx,
          p.active.publication,
          `players/${p.selected.season}`,
        )) ?? [],
    };
  },
});
export const search = query({
  args: {
    query: v.string(),
    season: v.optional(v.number()),
    team: v.optional(v.string()),
    position: v.optional(v.string()),
    limit: v.optional(v.number()),
    offset: v.optional(v.number()),
  },
  returns: t.searchResult,
  handler: async (ctx, args) => {
    const n = normalizePlayerSearch(args);
    const p = await selected(ctx, n.season);
    if (!p.selected) return { players: [], total: 0, hasMore: false };
    const all =
      (await view<NflPlayer[]>(
        ctx,
        p.active.publication,
        `players/${p.selected.season}`,
      )) ?? [];
    const compact = compactName(n.query);
    const rows = all.filter(
      (p) =>
        (!n.team || p.team === n.team) &&
        (!n.position || p.position === n.position) &&
        (!n.query ||
          p.name
            .normalize("NFKD")
            .replace(/\p{M}/gu, "")
            .toLowerCase()
            .includes(n.query) ||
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
    const active = await publication(ctx);
    const pub = active.publication;
    let id = args.id;
    let history = await view<PlayerHistoryView>(ctx, pub, `history/${id}`);
    if (!history) {
      id = await resolveId(ctx, pub, "player", id);
      history = await view<PlayerHistoryView>(ctx, pub, `history/${id}`);
    }
    if (!history) return null;
    const player =
      history.seasonStats.find((p) => p.season === args.season) ??
      history.seasonStats[0];
    if (!player) return null;
    const detail = (await view<PlayerDetailView>(
      ctx,
      pub,
      `player/${id}/${player.season}`,
    )) ?? { metrics: [], gameStats: [], games: [], sources: [] };
    const seasons = (await view<SeasonView[]>(ctx, pub, "seasons")) ?? [];
    const season = seasons.find((s) => s.season === player.season);
    return {
      player,
      ...(args.season !== undefined && args.season !== player.season
        ? {
            seasonFallback: { requested: args.season, selected: player.season },
          }
        : {}),
      seasons: history.seasonStats.map((p) => p.season),
      seasonStats: history.seasonStats,
      ...detail,
      careerMetrics: relevantMetrics(history.careerMetrics, player.position),
      careerCoverage: "partial" as const,
      coverage: season?.coverage ?? [],
      sources: detail.sources.length ? detail.sources : (season?.sources ?? []),
    };
  },
});
export const teamProfile = query({
  args: { id: v.string(), ...seasonArgs },
  returns: v.union(t.teamProfile, v.null()),
  handler: async (ctx, args) => {
    footballTeamId(args.id);
    if (args.season !== undefined) validateNflSeason(args.season);
    const active = await publication(ctx);
    const years = await view<number[]>(
      ctx,
      active.publication,
      `teamSeasons/${args.id}`,
    );
    if (!years?.length) return null;
    const season =
      args.season !== undefined && years.includes(args.season)
        ? args.season
        : years[0];
    const profile = await view<TeamProfile>(
      ctx,
      active.publication,
      `team/${args.id}/${season}`,
    );
    return profile
      ? {
          ...profile,
          ...(args.season !== undefined && season !== args.season
            ? { seasonFallback: { requested: args.season, selected: season } }
            : {}),
        }
      : null;
  },
});
export const gameProfile = query({
  args: { id: v.string() },
  returns: v.union(t.gameProfile, v.null()),
  handler: async (ctx, args) => {
    footballId(args.id);
    const active = await publication(ctx);
    const direct = await view<GameProfile>(
      ctx,
      active.publication,
      `game/${args.id}`,
    );
    if (direct) return direct;
    const id = await resolveId(ctx, active.publication, "game", args.id);
    return id === args.id
      ? null
      : view<GameProfile>(ctx, active.publication, `game/${id}`);
  },
});
