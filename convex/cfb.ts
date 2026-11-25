/** Public college football reads. Every query resolves a season's active
 * generation first, so a refresh in flight is never visible. */
import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  leaderCategory,
  overviewFields,
  player as playerDoc,
  playerStats,
  record,
  subdivision,
  team as teamDoc,
} from "./cfb/schema";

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
    const doc = await ctx.db
      .query("cfbOverviews")
      .withIndex("by_generation", (q) => q.eq("generation", selected.generation))
      .unique();
    if (!doc) return null;
    return {
      season: selected.season,
      seasons: all.map((s) => s.season),
      retrievedAt: selected.checkedAt,
      ...strip(doc),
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
    const doc = await ctx.db
      .query("cfbLeaders")
      .withIndex("by_generation", (q) => q.eq("generation", selected.generation))
      .unique();
    if (!doc) return null;
    return {
      season: selected.season,
      seasons: all.map((s) => s.season),
      retrievedAt: selected.checkedAt,
      categories: doc.categories,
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
