import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import {
  readMany,
  activeSeason,
  activeSeasons,
  seasonCatalog,
  snapshots,
  Snapshot,
  ReadBudget,
  resolveId,
} from "./read";
import * as t from "./validators";
import * as c from "./compact";
import { compactName } from "../src/lib/convex-model";
import { normalizePlayerSearch } from "../src/lib/football/queries";
import { footballId, footballTeamId } from "../src/lib/football/ids";
import { validateNflSeason } from "../src/lib/nflread";
import { relevantMetrics } from "../src/lib/football/position-metrics";
import { sumMetrics } from "./nflverse/model_metrics";
import { searchOrder } from "./nflverse/compact_projection";
import { SPIDER_GROUPS, spiderPeers, type SpiderGroup } from "../src/lib/football/spider";
import {
  HEADLINE_LEADERS,
  LEADER_METRICS,
  LEADER_ROWS,
  formatOf,
  leaderRow,
  minimumOf,
  ranked,
  seasonLeaders,
} from "./nflverse/leaders";
const seasonArgs = { season: v.optional(v.number()) };
async function selected(ctx: QueryCtx, requested?: number) {
  if (requested !== undefined) validateNflSeason(requested);
  const ref = await activeSeason(ctx, requested);
  return ref ? new Snapshot(ctx, ref) : undefined;
}
export const seasons = query({
  args: {},
  returns: v.array(v.number()),
  handler: async (ctx) => (await seasonCatalog(ctx)).map((r) => r.season),
});
export const sources = query({
  args: {},
  returns: v.object({
    sources: v.array(t.source),
    updatedAt: v.union(v.string(), v.null()),
  }),
  handler: async (ctx) => {
    const refs = await activeSeasons(ctx);
    return {
      sources: [
        ...new Map(
          refs.flatMap((r) => r.metadata.sources).map((s) => [`${s.url}/${s.retrievedAt}`, s]),
        ).values(),
      ],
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
    const reader = await selected(ctx, args.season);
    return reader ? (await reader.teams()).map((r) => r.team) : [];
  },
});
export const team = query({
  args: { id: v.string(), season: v.number() },
  returns: v.union(t.team, v.null()),
  handler: async (ctx, args) => {
    const id = footballTeamId(args.id),
      reader = await selected(ctx, args.season);
    return (await reader?.team(id))?.team ?? null;
  },
});
export const directory = query({
  args: {
    ...seasonArgs,
    kind: v.union(v.literal("games"), v.literal("teams")),
  },
  returns: v.union(t.directory, v.null()),
  handler: async (ctx, args) => {
    const reader = await selected(ctx, args.season);
    if (!reader) return null;
    return {
      season: reader.ref.season,
      seasons: (await seasonCatalog(ctx)).map((r) => r.season),
      teams: (await reader.teams()).map((r) => r.team),
      games: args.kind === "games" ? await reader.games() : [],
      coverage: reader.ref.metadata.coverage,
      sources: reader.ref.metadata.sources,
    };
  },
});
export const dataset = query({
  args: seasonArgs,
  returns: v.union(t.dataset, v.null()),
  handler: async (ctx, args) => {
    const reader = await selected(ctx, args.season);
    if (!reader) return null;
    return {
      schemaVersion: 1 as const,
      updatedAt: reader.ref.metadata.updatedAt,
      season: reader.ref.season,
      seasons: (await seasonCatalog(ctx)).map((r) => r.season),
      teams: (await reader.teams()).map((r) => r.team),
      games: await reader.games(),
      players: await reader.players(),
      coverage: reader.ref.metadata.coverage,
      sources: reader.ref.metadata.sources,
    };
  },
});
/** Season-wide peer distributions for one position group. Shared by every player
 * in the group, so one cached result serves all of their percentile profiles. */
export const positionPeers = query({
  args: { season: v.number(), group: v.string() },
  returns: v.union(
    v.object({
      group: v.string(),
      season: v.number(),
      players: v.number(),
      distributions: v.record(v.string(), v.array(v.number())),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    if (!Object.hasOwn(SPIDER_GROUPS, args.group)) return null;
    const reader = await selected(ctx, args.season);
    if (!reader) return null;
    return spiderPeers(args.group as SpiderGroup, reader.ref.season, await reader.players());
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
      reader = await selected(ctx, n.season);
    if (!reader) return { players: [], total: 0, hasMore: false };
    let ids: string[], total: number;
    if (!n.query)
      ({ ids, total } = await reader.postingSlice(
        `browse/${n.team ?? ""}/${n.position ?? ""}`,
        n.offset,
        n.limit,
      ));
    else {
      const compact = compactName(n.query);
      const rank = (p: c.SearchItem) =>
        p.compact === compact ? 0 : p.compact.startsWith(compact) ? 1 : 2;
      const rows = (await reader.names(n.query))
        .filter((p) => (!n.team || p.team === n.team) && (!n.position || p.position === n.position))
        .sort((a, b) => rank(a) - rank(b) || searchOrder(a, b));
      total = rows.length;
      ids = rows.slice(n.offset, n.offset + n.limit).map((p) => p.id);
    }
    const rows = await readMany(ids, (id) => reader.player(id));
    const players = rows.flatMap((row) => (row ? [c.unpackPlayer(row.player)] : []));
    return { players, total, hasMore: n.offset + n.limit < total };
  },
});
export const playerProfile = query({
  args: { id: v.string(), ...seasonArgs },
  returns: v.union(t.playerProfile, v.null()),
  handler: async (ctx, args) => {
    footballId(args.id);
    if (args.season !== undefined) validateNflSeason(args.season);
    // Profiles return season history and career totals, not just the selection.
    const readers = snapshots(ctx, await activeSeasons(ctx));
    async function history(id: string) {
      const rows = await readMany(readers, async (reader) => ({
        reader,
        row: await reader.player(id),
      }));
      return rows.flatMap(({ reader, row }) => (row ? [{ reader, row }] : []));
    }
    let id = args.id,
      rows = await history(id);
    if (!rows.length) {
      const alias = await resolveId(readers, "player", id);
      if (!alias) return null;
      id = alias;
      rows = await history(id);
    }
    const chosen = rows.find((r) => r.reader.ref.season === args.season) ?? rows[0];
    if (!chosen) return null;
    const { reader, row } = chosen;
    const [appearances, scopes] = await Promise.all([
      readMany(row.gameIds, async (gameId) => {
        const game = await reader.game(gameId);
        if (!game) throw new Error("BROKEN_GAME_LINK");
        const pages = await readMany(game.appearances, (hash) => reader.hash(hash));
        const stats = pages.flatMap((page) => {
          if (page.kind !== "appearances") throw new Error("BROKEN_APPEARANCES");
          const stat = page.items.find((s) => s.playerId === id);
          return stat
            ? [
                {
                  gameId,
                  date: game.game.date,
                  season: reader.ref.season,
                  metrics: c.expand(stat.metrics),
                },
              ]
            : [];
        });
        return { game: game.game, stats };
      }),
      readMany(rows, ({ reader }) => reader.scope(id, 2, "")),
    ]);
    const games = appearances.map(({ game }) => game);
    const gameStats = appearances.flatMap(({ stats }) => stats);
    const aggregates = scopes.flatMap((scope) => (scope ? [scope.metrics] : []));
    return {
      player: c.unpackPlayer(row.player),
      ...(args.season !== undefined && args.season !== reader.ref.season
        ? {
            seasonFallback: {
              requested: args.season,
              selected: reader.ref.season,
            },
          }
        : {}),
      seasons: rows.map((r) => r.reader.ref.season),
      seasonStats: rows.map((r) => c.unpackPlayer(r.row.player)),
      metrics: c.expand(row.metrics),
      gameStats,
      games,
      careerMetrics: relevantMetrics(sumMetrics(aggregates), row.player.position),
      careerCoverage: "partial" as const,
      coverage: reader.ref.metadata.coverage,
      sources: reader.ref.metadata.sources,
    };
  },
});
export const teamProfile = query({
  args: { id: v.string(), ...seasonArgs },
  returns: v.union(t.teamProfile, v.null()),
  handler: async (ctx, args) => {
    const id = footballTeamId(args.id);
    if (args.season !== undefined) validateNflSeason(args.season);
    const readers = snapshots(ctx, await activeSeasons(ctx));
    const rows = await readMany(readers, async (reader) => ({
      reader,
      row: await reader.team(id),
    }));
    const history = rows.flatMap(({ reader, row }) => (row ? [{ reader, row }] : []));
    const chosen = history.find((r) => r.reader.ref.season === args.season) ?? history[0];
    if (!chosen) return null;
    const { reader, row } = chosen;
    const [roster, schedule] = await Promise.all([
      readMany(row.roster, (hash) => reader.hash(hash)),
      readMany(row.gameIds, (gameId) => reader.game(gameId)),
    ]);
    const players = roster.flatMap((page) => {
      if (page.kind !== "players") throw new Error("BROKEN_ROSTER");
      return page.items.map(c.unpackPlayer);
    });
    const games = schedule.flatMap((game) => (game ? [game.game] : []));
    return {
      team: row.team,
      season: reader.ref.season,
      seasons: history.map((r) => r.reader.ref.season),
      ...(args.season !== undefined && args.season !== reader.ref.season
        ? {
            seasonFallback: {
              requested: args.season,
              selected: reader.ref.season,
            },
          }
        : {}),
      rosterStatsScope: "team" as const,
      seasonHistory: history.map((r) => ({
        season: r.reader.ref.season,
        metrics: c.expand(r.row.metrics).filter((m) => m.category === "record"),
      })),
      historyCoverage: "partial" as const,
      players,
      games,
      metrics: c.expand(row.metrics),
      coverage: reader.ref.metadata.coverage,
      sources: reader.ref.metadata.sources,
    };
  },
});
async function findGame(ctx: QueryCtx, id: string) {
  footballId(id);
  // Native game IDs carry their season. Only unresolved IDs/aliases need history.
  // Share the content budget even when the direct lookup falls through to aliases.
  const budget = new ReadBudget();
  if (/^\d{4}_/.test(id)) {
    const ref = await activeSeason(ctx, +id.slice(0, 4));
    if (ref) {
      const reader = new Snapshot(ctx, ref, budget);
      const game = await reader.game(id);
      if (game) return { reader, game };
    }
  }
  const readers = snapshots(ctx, await activeSeasons(ctx), budget);
  async function lookup(id: string) {
    for (const reader of readers) {
      if (/^\d{4}_/.test(id) && +id.slice(0, 4) !== reader.ref.season) continue;
      const game = await reader.game(id);
      if (game) return { reader, game };
    }
    return null;
  }
  const direct = await lookup(id);
  if (direct) return direct;
  const alias = await resolveId(readers, "game", id);
  return alias ? lookup(alias) : null;
}
async function signature(reader: Snapshot, id: string, offset: number) {
  if (!reader.ref.cursorSecret) throw new Error("CURSOR_KEY_MISSING");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(reader.ref.cursorSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(JSON.stringify([reader.ref._id, id, offset])),
  );
  return [...new Uint8Array(signed)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function playPage(
  reader: Snapshot,
  game: Extract<c.Content, { kind: "game" }>,
  cursor?: string,
  limit = 50,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("INVALID_PLAY_LIMIT");
  let offset = 0;
  if (cursor !== undefined) {
    try {
      if (cursor.length > 1000) throw new Error();
      const decoded: unknown = JSON.parse(atob(cursor));
      if (!Array.isArray(decoded) || decoded.length !== 4) throw new Error();
      const [snapshot, id, start, mac] = decoded;
      if (
        snapshot !== reader.ref._id ||
        id !== game.game.id ||
        !Number.isSafeInteger(start) ||
        start <= 0 ||
        start >= game.playCount ||
        mac !== (await signature(reader, id, start))
      )
        throw new Error();
      offset = start;
    } catch {
      throw new Error("INVALID_OR_STALE_PLAY_CURSOR");
    }
  }
  const plays = [];
  for (const chunk of game.chunks) {
    if (chunk.start + chunk.count <= offset || chunk.start >= offset + limit) continue;
    const page = await reader.hash(chunk.hash);
    if (
      page.kind !== "plays" ||
      page.gameId !== game.game.id ||
      page.start !== chunk.start ||
      page.plays.length !== chunk.count
    )
      throw new Error("BROKEN_PLAY_CHUNK");
    plays.push(
      ...page.plays.slice(
        Math.max(0, offset - chunk.start),
        Math.min(chunk.count, offset + limit - chunk.start),
      ),
    );
  }
  const end = offset + plays.length;
  return {
    plays,
    available: game.playDetailAvailable,
    nextCursor:
      end < game.playCount
        ? btoa(
            JSON.stringify([
              reader.ref._id,
              game.game.id,
              end,
              await signature(reader, game.game.id, end),
            ]),
          )
        : null,
  };
}
export const gamePlays = query({
  args: {
    id: v.string(),
    cursor: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  returns: v.object({
    plays: t.gameProfile.fields.plays,
    nextCursor: v.union(v.string(), v.null()),
    available: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const found = await findGame(ctx, args.id);
    if (!found) {
      if (args.cursor !== undefined) throw new Error("INVALID_OR_STALE_PLAY_CURSOR");
      return { plays: [], nextCursor: null, available: false };
    }
    return playPage(found.reader, found.game, args.cursor, args.limit);
  },
});
export const gameProfile = query({
  args: { id: v.string() },
  returns: v.union(t.gameProfile, v.null()),
  handler: async (ctx, args) => {
    const found = await findGame(ctx, args.id);
    if (!found) return null;
    const { reader, game } = found;
    const [teamRows, appearances, page] = await Promise.all([
      readMany([game.game.homeTeam, game.game.awayTeam], (id) => reader.team(id)),
      readMany(game.appearances, (hash) => reader.hash(hash)),
      playPage(reader, game),
    ]);
    const teams = teamRows.flatMap((team) => (team ? [team.team] : []));
    const stats = appearances.flatMap((page) => {
      if (page.kind !== "appearances") throw new Error("BROKEN_APPEARANCES");
      return page.items;
    });
    const playerStats = await readMany(stats, async (s) => {
      const player = await reader.player(s.playerId);
      if (!player) throw new Error("BROKEN_PLAYER_LINK");
      return {
        player: c.appearancePlayer(c.unpackPlayer(player.player), s.team),
        metrics: c.expand(s.metrics),
      };
    });
    return {
      game: game.game,
      teams,
      playerStats,
      teamStats: game.teamStats.map((s) => ({
        teamId: s.teamId,
        metrics: c.expand(s.metrics),
      })),
      plays: page.plays,
      playCount: game.playCount,
      playDetailAvailable: page.available,
      nextPlayCursor: page.nextCursor,
      sources: reader.ref.metadata.sources,
    };
  },
});

const seasonTypeArg = v.optional(v.union(v.literal("REG"), v.literal("POST")));
const leaderCategory = v.object({
  key: v.string(),
  label: v.string(),
  format: v.union(v.literal("int"), v.literal("dec1"), v.literal("pct1")),
  /** Qualification for rate statistics, e.g. "100 attempts". */
  minimum: v.union(v.string(), v.null()),
  rows: v.array(leaderRow.extend({ rank: v.number() })),
});
/** Season leaderboards. `keys` picks question metrics (default: the headline
 * set); rate statistics list qualified players only. Up to 25 rows each. */
export const leaders = query({
  args: {
    ...seasonArgs,
    seasonType: seasonTypeArg,
    keys: v.optional(v.array(v.string())),
    limit: v.optional(v.number()),
  },
  returns: v.union(
    v.object({
      season: v.number(),
      seasons: v.array(v.number()),
      seasonType: v.union(v.literal("REG"), v.literal("POST")),
      categories: v.array(leaderCategory),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const limit = args.limit ?? 10;
    if (!Number.isInteger(limit) || limit < 1 || limit > LEADER_ROWS)
      throw new Error("INVALID_LEADER_LIMIT");
    const keys = args.keys ?? HEADLINE_LEADERS.map((h) => h.key);
    if (keys.length > LEADER_METRICS.length) throw new Error("INVALID_LEADER_KEYS");
    const metrics = keys.map((key) => {
      const metric = LEADER_METRICS.find((m) => m.key === key);
      if (!metric) throw new Error("UNKNOWN_LEADER_METRIC");
      return metric;
    });
    if (args.season !== undefined) validateNflSeason(args.season);
    const ref = await activeSeason(ctx, args.season);
    if (!ref) return null;
    const seasonType = args.seasonType ?? "REG";
    const { metrics: stored } = await seasonLeaders(ctx, ref, seasonType === "POST" ? 3 : 2);
    return {
      season: ref.season,
      seasons: (await seasonCatalog(ctx)).map((r) => r.season),
      seasonType,
      categories: metrics.map((metric) => ({
        key: metric.key,
        label: metric.label,
        format: formatOf(metric),
        minimum: minimumOf(metric),
        rows: ranked(stored.find((m) => m.key === metric.key)?.rows ?? [], limit),
      })),
    };
  },
});

const snapshotTeam = v.object({
  id: v.string(),
  abbreviation: v.union(v.string(), v.null()),
  name: v.string(),
  logo: v.union(v.string(), v.null()),
});
const SNAPSHOT_LEADERS = ["passingYards", "rushingYards", "receivingYards", "sacks"];
/** Home-hub glance: the latest week with results and the top three of a few
 * headline statistics. The newest season without a result yet falls back to
 * the previous one. */
export const snapshot = query({
  args: {},
  returns: v.union(
    v.object({
      season: v.number(),
      seasonType: v.string(),
      week: v.number(),
      games: v.array(
        t.game.pick("id", "date", "awayScore", "homeScore", "status").extend({
          away: snapshotTeam,
          home: snapshotTeam,
        }),
      ),
      leaders: v.array(leaderCategory),
    }),
    v.null(),
  ),
  handler: async (ctx) => {
    for (const pointer of (await seasonCatalog(ctx)).slice(0, 2)) {
      const ref = await activeSeason(ctx, pointer.season);
      if (!ref) continue;
      const reader = new Snapshot(ctx, ref);
      const played = (await reader.games()).filter(
        (g) => g.completed !== false && g.homeScore !== null && g.awayScore !== null,
      );
      const last = played.at(-1);
      if (!last) continue;
      const teams = new Map((await reader.teams()).map(({ team }) => [team.id, team]));
      const side = (id: string) => {
        const team = teams.get(id);
        return {
          id,
          abbreviation: team?.abbreviation ?? null,
          name: team?.name ?? id,
          logo: team?.logo ?? null,
        };
      };
      const type = last.seasonType === "POST" ? 3 : 2;
      const { metrics } = await seasonLeaders(ctx, ref, type);
      return {
        season: ref.season,
        seasonType: last.seasonType,
        week: last.week,
        games: played
          .filter((g) => g.seasonType === last.seasonType && g.week === last.week)
          .map((g) => ({
            id: g.id,
            date: g.date,
            awayScore: g.awayScore,
            homeScore: g.homeScore,
            status: g.status ?? null,
            away: side(g.awayTeam),
            home: side(g.homeTeam),
          })),
        leaders: SNAPSHOT_LEADERS.map((key) => {
          const metric = LEADER_METRICS.find((m) => m.key === key)!;
          return {
            key,
            label: metric.label,
            format: formatOf(metric),
            minimum: minimumOf(metric),
            rows: ranked(metrics.find((m) => m.key === key)?.rows ?? [], 3),
          };
        }),
      };
    }
    return null;
  },
});
