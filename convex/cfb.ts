/** Public college football reads. Every query resolves a season's active
 * generation first, so a refresh in flight is never visible. */
import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  boxSide,
  type CfbBoxSides,
  conference,
  game as gameDoc,
  leaderCategory,
  overviewFields,
  player as playerDoc,
  playerStats,
  record,
  scheduleGame,
  subdivision,
  team as teamDoc,
  week,
} from "./cfb/schema";
import { CFB_GROUPS } from "../src/lib/cfb/metrics";
import { prospect, recruitTeam } from "./cfb/recruiting_model";
import { unpackJson } from "./pack";
import { leaderCategoriesOf, overviewOf, recruitingOf } from "./cfb/stored";

/** Far above the number of seasons the sources cover (2004 onward). */
const MAX_SEASONS = 64;
const MAX_ROSTER = 400;
const text = v.union(v.string(), v.null());
const num = v.union(v.number(), v.null());
const season = v.optional(v.number());
/** `retrievedAt` is when upstream was last read and matched this data (ms). */
const provenance = {
  season: v.number(),
  seasons: v.array(v.number()),
  retrievedAt: v.number(),
};

type Active = {
  season: number;
  generation: Id<"cfbGenerations">;
  checkedAt: number;
};

async function activeSeasons(ctx: QueryCtx): Promise<Active[]> {
  const rows = await ctx.db
    .query("cfbSeasons")
    .withIndex("by_season")
    .order("desc")
    .take(MAX_SEASONS);
  return rows.flatMap((row) =>
    row.active
      ? [
          {
            season: row.season,
            generation: row.active,
            checkedAt: row.checkedAt,
          },
        ]
      : [],
  );
}
/** The requested season, or the latest one when none is requested. */
function select(seasons: Active[], requested: number | undefined) {
  return requested === undefined ? seasons[0] : seasons.find((s) => s.season === requested);
}
const isId = (id: string) => /^\d{1,12}$/.test(id);
type Stored = {
  _id: unknown;
  _creationTime: unknown;
  generation: unknown;
  season: unknown;
};
/** Drop storage bookkeeping so a document matches its published validator. */
function strip<T extends Stored>(doc: T): Omit<T, keyof Stored> {
  const fields: Partial<T> = { ...doc };
  delete fields._id;
  delete fields._creationTime;
  delete fields.generation;
  delete fields.season;
  return fields as Omit<T, keyof Stored>;
}

export const seasons = query({
  args: {},
  returns: v.array(v.number()),
  handler: async (ctx) => (await activeSeasons(ctx)).map((s) => s.season),
});

export const overview = query({
  args: { season },
  returns: v.union(v.object({ ...provenance, ...overviewFields }), v.null()),
  handler: async (ctx, args) => {
    const all = await activeSeasons(ctx);
    const selected = select(all, args.season);
    if (!selected) return null;
    const doc = await overviewDoc(ctx, selected.generation);
    if (!doc) return null;
    return {
      season: selected.season,
      seasons: all.map((s) => s.season),
      retrievedAt: selected.checkedAt,
      ...doc,
    };
  },
});

export const leaders = query({
  args: { season },
  returns: v.union(v.object({ ...provenance, categories: v.array(leaderCategory) }), v.null()),
  handler: async (ctx, args) => {
    const all = await activeSeasons(ctx);
    const selected = select(all, args.season);
    if (!selected) return null;
    const categories = await leaderCategories(ctx, selected.generation);
    if (!categories) return null;
    return {
      season: selected.season,
      seasons: all.map((s) => s.season),
      retrievedAt: selected.checkedAt,
      categories,
    };
  },
});

const rosterPlayer = v.object({
  playerId: v.string(),
  name: v.string(),
  position: text,
  group: text,
  jersey: text,
  classYear: text,
  headshot: text,
  games: v.number(),
  stats: playerStats,
});
const teamSeason = v.object({
  season: v.number(),
  conference: v.string(),
  subdivision,
  rank: num,
  overall: record,
  conferenceRecord: record,
  pointsFor: v.number(),
  pointsAgainst: v.number(),
  games: v.number(),
});

/** `seasons` lists the seasons in which this team has a profile. */
export const team = query({
  args: { id: v.string(), season },
  returns: v.union(
    v.object({
      ...provenance,
      team: teamDoc,
      roster: v.array(rosterPlayer),
      history: v.array(teamSeason),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    if (!isId(args.id)) return null;
    const all = await activeSeasons(ctx);
    const docs = (
      await Promise.all(
        all.map(async (entry) => ({
          entry,
          doc: await ctx.db
            .query("cfbTeams")
            .withIndex("by_generation_and_team", (q) =>
              q.eq("generation", entry.generation).eq("teamId", args.id),
            )
            .unique(),
        })),
      )
    ).flatMap(({ entry, doc }) => (doc ? [{ entry, doc }] : []));
    const selected =
      args.season === undefined ? docs[0] : docs.find((d) => d.entry.season === args.season);
    if (!selected) return null;
    const roster = await ctx.db
      .query("cfbPlayers")
      .withIndex("by_generation_and_team", (q) =>
        q.eq("generation", selected.entry.generation).eq("teamId", args.id),
      )
      .take(MAX_ROSTER);
    return {
      season: selected.entry.season,
      seasons: docs.map((d) => d.entry.season),
      retrievedAt: selected.entry.checkedAt,
      team: strip(selected.doc),
      roster: roster.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        position: p.position,
        group: p.group,
        jersey: p.jersey,
        classYear: p.classYear,
        headshot: p.headshot,
        games: p.games,
        stats: p.stats,
      })),
      history: docs.map(({ entry, doc }) => ({
        season: entry.season,
        conference: doc.conference,
        subdivision: doc.subdivision,
        rank: doc.rank,
        overall: doc.overall,
        conferenceRecord: doc.conferenceRecord,
        pointsFor: doc.pointsFor,
        pointsAgainst: doc.pointsAgainst,
        games: doc.games,
      })),
    };
  },
});

const playerTeam = v.object({
  teamId: v.string(),
  name: v.string(),
  logo: text,
  color: text,
  alternateColor: text,
  conference: v.string(),
  subdivision,
});
const playerSeason = v.object({
  season: v.number(),
  teamId: v.string(),
  team: v.string(),
  position: text,
  classYear: text,
  games: v.number(),
  stats: playerStats,
});

/** `seasons` lists the seasons in which this player appears. */
export const player = query({
  args: { id: v.string(), season },
  returns: v.union(
    v.object({
      ...provenance,
      player: playerDoc,
      team: v.union(playerTeam, v.null()),
      career: v.array(playerSeason),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    if (!isId(args.id)) return null;
    const all = await activeSeasons(ctx);
    const docs = (
      await Promise.all(
        all.map(async (entry) => ({
          entry,
          doc: await ctx.db
            .query("cfbPlayers")
            .withIndex("by_generation_and_player", (q) =>
              q.eq("generation", entry.generation).eq("playerId", args.id),
            )
            .unique(),
        })),
      )
    ).flatMap(({ entry, doc }) => (doc ? [{ entry, doc }] : []));
    const selected =
      args.season === undefined ? docs[0] : docs.find((d) => d.entry.season === args.season);
    if (!selected) return null;
    const club = await ctx.db
      .query("cfbTeams")
      .withIndex("by_generation_and_team", (q) =>
        q.eq("generation", selected.entry.generation).eq("teamId", selected.doc.teamId),
      )
      .unique();
    return {
      season: selected.entry.season,
      seasons: docs.map((d) => d.entry.season),
      retrievedAt: selected.entry.checkedAt,
      player: strip(selected.doc),
      team: club && {
        teamId: club.teamId,
        name: club.name,
        logo: club.logo,
        color: club.color,
        alternateColor: club.alternateColor,
        conference: club.conference,
        subdivision: club.subdivision,
      },
      career: docs.map(({ entry, doc }) => ({
        season: entry.season,
        teamId: doc.teamId,
        team: doc.team,
        position: doc.position,
        classYear: doc.classYear,
        games: doc.games,
        stats: doc.stats,
      })),
    };
  },
});

/** Name search within one season's published players and teams. */
export const search = query({
  args: { query: v.string(), season },
  returns: v.union(
    v.object({
      ...provenance,
      players: v.array(
        v.object({
          playerId: v.string(),
          name: v.string(),
          teamId: v.string(),
          team: v.string(),
          position: text,
          headshot: text,
        }),
      ),
      teams: v.array(
        v.object({
          teamId: v.string(),
          name: v.string(),
          logo: text,
          conference: v.string(),
          subdivision,
        }),
      ),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const all = await activeSeasons(ctx);
    const selected = select(all, args.season);
    if (!selected) return null;
    const term = args.query.trim().slice(0, 64);
    const { generation } = selected;
    const [players, teams] =
      term.length < 2
        ? [[], []]
        : await Promise.all([
            ctx.db
              .query("cfbPlayers")
              .withSearchIndex("search_name", (q) =>
                q.search("name", term).eq("generation", generation),
              )
              .take(25),
            ctx.db
              .query("cfbTeams")
              .withSearchIndex("search_name", (q) =>
                q.search("name", term).eq("generation", generation),
              )
              .take(8),
          ]);
    return {
      season: selected.season,
      seasons: all.map((s) => s.season),
      retrievedAt: selected.checkedAt,
      players: players.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        teamId: p.teamId,
        team: p.team,
        position: p.position,
        headshot: p.headshot,
      })),
      teams: teams.map((t) => ({
        teamId: t.teamId,
        name: t.name,
        logo: t.logo,
        conference: t.conference,
        subdivision: t.subdivision,
      })),
    };
  },
});

/** A generation's overview and leaders, unpacked; null when not stored. */
async function overviewDoc(ctx: QueryCtx, generation: Id<"cfbGenerations">) {
  const doc = await ctx.db
    .query("cfbOverviews")
    .withIndex("by_generation", (q) => q.eq("generation", generation))
    .unique();
  return doc && overviewOf(doc);
}
async function leaderCategories(ctx: QueryCtx, generation: Id<"cfbGenerations">) {
  const doc = await ctx.db
    .query("cfbLeaders")
    .withIndex("by_generation", (q) => q.eq("generation", generation))
    .unique();
  return doc && leaderCategoriesOf(doc);
}
const seasonType = v.union(v.literal("regular"), v.literal("postseason"));
const weekRef = v.object({ seasonType, week: v.number() });
/** The latest week with a final score, else the first scheduled week. */
function currentWeek(
  weeks: {
    seasonType: "regular" | "postseason";
    week: number;
    completed: number;
  }[],
) {
  const played = weeks.filter((w) => w.completed > 0).at(-1) ?? weeks[0];
  return played ? { seasonType: played.seasonType, week: played.week } : null;
}

/** One team of the playoff field, with what a bracket draws it with. */
const seedEntry = v.object({
  seed: v.number(),
  teamId: v.string(),
  name: v.string(),
  abbreviation: text,
  logo: text,
});

/** Scoreboard weeks of a season, regular season first, the current one, and
 * the playoff field in seed order once it is published. */
export const weeks = query({
  args: { season },
  returns: v.union(
    v.object({
      ...provenance,
      weeks: v.array(week),
      current: v.union(weekRef, v.null()),
      seeds: v.array(seedEntry),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const all = await activeSeasons(ctx);
    const selected = select(all, args.season);
    if (!selected) return null;
    const doc = await overviewDoc(ctx, selected.generation);
    if (!doc) return null;
    const list = doc.weeks ?? [];
    // The standings in the same document name every Division I team.
    const listed = new Map(
      [...doc.fbs, ...doc.fcs].flatMap((conference) =>
        conference.teams.map((team) => [team.teamId, team] as const),
      ),
    );
    return {
      season: selected.season,
      seasons: all.map((s) => s.season),
      retrievedAt: selected.checkedAt,
      weeks: list,
      current: currentWeek(list),
      seeds: (doc.poll?.seeds ?? []).flatMap(({ seed, teamId, name }) =>
        teamId
          ? [
              {
                seed,
                teamId,
                name: listed.get(teamId)?.name ?? name,
                abbreviation: listed.get(teamId)?.abbreviation ?? null,
                logo: listed.get(teamId)?.logo ?? null,
              },
            ]
          : [],
      ),
    };
  },
});

const MAX_WEEK_GAMES = 400;
const gameOrder = (a: { date: string | null; gameId: string }, b: typeof a) =>
  (a.date ?? "").localeCompare(b.date ?? "") || Number(a.gameId) - Number(b.gameId);
/** Every game of one week. `subdivision` keeps games with at least one team
 * of that subdivision. Week defaults to the current week. */
export const scoreboard = query({
  args: {
    season,
    seasonType: v.optional(seasonType),
    week: v.optional(v.number()),
    subdivision: v.optional(subdivision),
  },
  returns: v.union(
    v.object({
      ...provenance,
      seasonType,
      week: v.number(),
      weeks: v.array(week),
      games: v.array(gameDoc),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const all = await activeSeasons(ctx);
    const selected = select(all, args.season);
    if (!selected) return null;
    const doc = await overviewDoc(ctx, selected.generation);
    const list = doc?.weeks ?? [];
    const target =
      args.week !== undefined
        ? {
            seasonType: args.seasonType ?? ("regular" as const),
            week: args.week,
          }
        : currentWeek(
            args.seasonType ? list.filter((w) => w.seasonType === args.seasonType) : list,
          );
    if (!target || !Number.isInteger(target.week)) return null;
    const rows = await ctx.db
      .query("cfbGames")
      .withIndex("by_generation_and_week", (q) =>
        q
          .eq("generation", selected.generation)
          .eq("seasonType", target.seasonType)
          .eq("week", target.week),
      )
      .take(MAX_WEEK_GAMES);
    return {
      season: selected.season,
      seasons: all.map((s) => s.season),
      retrievedAt: selected.checkedAt,
      ...target,
      weeks: list,
      games: rows
        .filter(
          (game) =>
            !args.subdivision ||
            game.home.subdivision === args.subdivision ||
            game.away.subdivision === args.subdivision,
        )
        .map(strip)
        .sort(gameOrder),
    };
  },
});

/** One game with its box score (team lines and every player line). */
export const game = query({
  args: { id: v.string() },
  returns: v.union(
    v.object({
      season: v.number(),
      retrievedAt: v.number(),
      game: gameDoc,
      box: v.union(v.object({ home: boxSide, away: boxSide }), v.null()),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    if (!isId(args.id)) return null;
    // One row per generation that holds the game: the active one and, during
    // a refresh's cleanup, the one it replaced.
    const rows = await ctx.db
      .query("cfbGames")
      .withIndex("by_game", (q) => q.eq("gameId", args.id))
      .take(8);
    for (const row of rows) {
      const current = await ctx.db
        .query("cfbSeasons")
        .withIndex("by_season", (q) => q.eq("season", row.season))
        .unique();
      if (current?.active !== row.generation) continue;
      const box = row.boxScore
        ? await ctx.db
            .query("cfbGameBoxes")
            .withIndex("by_generation_and_game", (q) =>
              q.eq("generation", row.generation).eq("gameId", args.id),
            )
            .unique()
        : null;
      return {
        season: row.season,
        retrievedAt: current.checkedAt,
        game: strip(row),
        box: box ? unpackJson<CfbBoxSides>(box.packed) : null,
      };
    }
    return null;
  },
});

/** Far above a team's games in one season, bowls and playoffs included. */
const MAX_TEAM_GAMES = 32;
/** A player's line in every completed game of their team's season, from the
 * game box scores: the whole game log in one read. `stats` is null when the box
 * score has no line for the player; `boxScore` is false when the game has no
 * published box score, or one that lists neither side as the player's team.
 * That is "unknown", never "did not play". */
export const playerGames = query({
  args: { id: v.string(), season: v.number() },
  returns: v.union(
    v.object({
      season: v.number(),
      teamId: v.string(),
      entries: v.array(
        v.object({
          game: scheduleGame,
          stats: v.union(playerStats, v.null()),
          boxScore: v.boolean(),
        }),
      ),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    if (!isId(args.id)) return null;
    const current = await ctx.db
      .query("cfbSeasons")
      .withIndex("by_season", (q) => q.eq("season", args.season))
      .unique();
    const generation = current?.active;
    if (!generation) return null;
    const player = await ctx.db
      .query("cfbPlayers")
      .withIndex("by_generation_and_player", (q) =>
        q.eq("generation", generation).eq("playerId", args.id),
      )
      .unique();
    if (!player) return null;
    const { teamId } = player;
    const club = await ctx.db
      .query("cfbTeams")
      .withIndex("by_generation_and_team", (q) =>
        q.eq("generation", generation).eq("teamId", teamId),
      )
      .unique();
    if (!club) return null;
    const games = club.schedule.filter((game) => game.completed).slice(0, MAX_TEAM_GAMES);
    const boxes = await Promise.all(
      games.map((game) =>
        ctx.db
          .query("cfbGameBoxes")
          .withIndex("by_generation_and_game", (q) =>
            q.eq("generation", generation).eq("gameId", game.gameId),
          )
          .unique(),
      ),
    );
    return {
      season: args.season,
      teamId,
      entries: games.map((game, index) => {
        const stored = boxes[index];
        const box = stored && unpackJson<CfbBoxSides>(stored.packed);
        const side =
          box?.home.teamId === teamId ? box.home : box?.away.teamId === teamId ? box.away : null;
        return {
          game,
          stats: side?.players.find((line) => line.playerId === args.id)?.stats ?? null,
          boxScore: side !== null,
        };
      }),
    };
  },
});

/** Every Division I team of a season by subdivision and conference, in
 * standings order. */
export const teams = query({
  args: { season },
  returns: v.union(
    v.object({
      ...provenance,
      fbs: v.array(conference),
      fcs: v.array(conference),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const all = await activeSeasons(ctx);
    const selected = select(all, args.season);
    if (!selected) return null;
    const doc = await overviewDoc(ctx, selected.generation);
    if (!doc) return null;
    return {
      season: selected.season,
      seasons: all.map((s) => s.season),
      retrievedAt: selected.checkedAt,
      fbs: doc.fbs,
      fcs: doc.fcs,
    };
  },
});

const browsePlayer = v.object({
  playerId: v.string(),
  name: v.string(),
  teamId: v.string(),
  team: v.string(),
  position: text,
  group: text,
  classYear: text,
  headshot: text,
  games: v.number(),
  production: v.number(),
  stats: playerStats,
});
const MAX_BROWSE = 50;
/** FBS players of a season by production, highest first. Filter by position
 * group and/or team; page with the returned cursor. */
export const players = query({
  args: {
    season,
    group: v.optional(v.string()),
    teamId: v.optional(v.string()),
    cursor: v.optional(v.union(v.string(), v.null())),
    limit: v.optional(v.number()),
  },
  returns: v.union(
    v.object({
      ...provenance,
      players: v.array(browsePlayer),
      cursor: v.union(v.string(), v.null()),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const limit = args.limit ?? 25;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_BROWSE)
      throw new Error("CFB_INVALID_LIMIT");
    if (args.group !== undefined && !(CFB_GROUPS as readonly string[]).includes(args.group))
      return null;
    if (args.teamId !== undefined && !isId(args.teamId)) return null;
    const all = await activeSeasons(ctx);
    const selected = select(all, args.season);
    if (!selected) return null;
    const { generation } = selected;
    const view = (p: Doc<"cfbPlayers">) => ({
      playerId: p.playerId,
      name: p.name,
      teamId: p.teamId,
      team: p.team,
      position: p.position,
      group: p.group,
      classYear: p.classYear,
      headshot: p.headshot,
      games: p.games,
      production: p.production ?? 0,
      stats: p.stats,
    });
    let page: Doc<"cfbPlayers">[];
    let cursor: string | null;
    if (args.teamId !== undefined) {
      // A roster is bounded: sort it in memory and page by offset.
      const offset = args.cursor ? Number(args.cursor) : 0;
      if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("CFB_INVALID_CURSOR");
      const roster = (
        await ctx.db
          .query("cfbPlayers")
          .withIndex("by_generation_and_team", (q) =>
            q.eq("generation", generation).eq("teamId", args.teamId!),
          )
          .take(MAX_ROSTER)
      )
        .filter((p) => args.group === undefined || p.group === args.group)
        .sort(
          (a, b) =>
            (b.production ?? 0) - (a.production ?? 0) ||
            a.name.localeCompare(b.name) ||
            Number(a.playerId) - Number(b.playerId),
        );
      page = roster.slice(offset, offset + limit);
      cursor = offset + limit < roster.length ? String(offset + limit) : null;
    } else {
      const ordered =
        args.group === undefined
          ? ctx.db
              .query("cfbPlayers")
              .withIndex("by_generation_and_production", (q) => q.eq("generation", generation))
          : ctx.db
              .query("cfbPlayers")
              .withIndex("by_generation_group_and_production", (q) =>
                q.eq("generation", generation).eq("group", args.group!),
              );
      const result = await ordered
        .order("desc")
        .paginate({ cursor: args.cursor ?? null, numItems: limit });
      page = result.page;
      cursor = result.isDone ? null : result.continueCursor;
    }
    return {
      season: selected.season,
      seasons: all.map((s) => s.season),
      retrievedAt: selected.checkedAt,
      players: page.map(view),
      cursor,
    };
  },
});

const snapshotSide = v.object({
  teamId: v.string(),
  name: v.string(),
  abbreviation: text,
  logo: text,
  rank: num,
  points: num,
  linked: v.boolean(),
});
const SNAPSHOT_GAMES = 12;
const SNAPSHOT_LEADERS = ["passYds", "rushYds", "recYds", "sacks"];
/** Home-hub glance: the latest week with results (FBS games, ranked teams
 * first), the AP top five and the top three of a few headline statistics. */
export const snapshot = query({
  args: {},
  returns: v.union(
    v.object({
      season: v.number(),
      seasonType,
      week: v.number(),
      games: v.array(
        v.object({
          gameId: v.string(),
          date: text,
          completed: v.boolean(),
          home: snapshotSide,
          away: snapshotSide,
        }),
      ),
      poll: v.union(
        v.object({
          label: v.string(),
          ranks: v.array(
            v.object({
              rank: v.number(),
              teamId: text,
              name: v.string(),
              record: text,
            }),
          ),
        }),
        v.null(),
      ),
      leaders: v.array(leaderCategory),
    }),
    v.null(),
  ),
  handler: async (ctx) => {
    for (const selected of (await activeSeasons(ctx)).slice(0, 2)) {
      const doc = await overviewDoc(ctx, selected.generation);
      const played = (doc?.weeks ?? []).filter((w) => w.completed > 0).at(-1);
      if (!doc || !played) continue;
      const games = await ctx.db
        .query("cfbGames")
        .withIndex("by_generation_and_week", (q) =>
          q
            .eq("generation", selected.generation)
            .eq("seasonType", played.seasonType)
            .eq("week", played.week),
        )
        .take(MAX_WEEK_GAMES);
      const best = (g: (typeof games)[number]) =>
        Math.min(g.home.rank ?? Infinity, g.away.rank ?? Infinity);
      const side = (s: (typeof games)[number]["home"]) => ({
        teamId: s.teamId,
        name: s.name,
        abbreviation: s.abbreviation,
        logo: s.logo,
        rank: s.rank,
        points: s.points,
        linked: s.linked,
      });
      const leaders = await leaderCategories(ctx, selected.generation);
      return {
        season: selected.season,
        seasonType: played.seasonType,
        week: played.week,
        games: games
          .filter((g) => g.home.subdivision === "fbs" || g.away.subdivision === "fbs")
          .sort((a, b) => best(a) - best(b) || gameOrder(a, b))
          .slice(0, SNAPSHOT_GAMES)
          .map((g) => ({
            gameId: g.gameId,
            date: g.date,
            completed: g.completed,
            home: side(g.home),
            away: side(g.away),
          })),
        poll: doc.poll && {
          label: doc.poll.label,
          ranks: doc.poll.ranks.slice(0, 5).map(({ rank, teamId, name, record }) => ({
            rank,
            teamId,
            name,
            record,
          })),
        },
        leaders: SNAPSHOT_LEADERS.flatMap((key) => {
          const category = leaders?.find((c) => c.key === key);
          return category ? [{ ...category, rows: category.rows.slice(0, 3) }] : [];
        }),
      };
    }
    return null;
  },
});

/** One On3 recruiting class (the latest stored when `year` is omitted), with
 * every stored class year for navigation. */
export const recruitingClass = query({
  args: { year: v.optional(v.number()) },
  returns: v.union(
    v.object({
      year: v.number(),
      years: v.array(v.number()),
      retrievedAt: v.number(),
      teams: v.array(recruitTeam),
      prospects: v.array(prospect),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const classes = await ctx.db.query("cfbRecruiting").withIndex("by_year").order("desc").take(16);
    const selected =
      args.year === undefined ? classes[0] : classes.find((row) => row.year === args.year);
    if (!selected) return null;
    return {
      year: selected.year,
      years: classes.map((row) => row.year),
      retrievedAt: selected.retrievedAt,
      ...recruitingOf(selected),
    };
  },
});
