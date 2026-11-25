import { defineTable } from "convex/server";
import { v, type Infer } from "convex/values";

// College football tables. Spread into the root schema; owned by convex/cfb/.
//
// A season is published as one generation: every document carries the
// generation it belongs to and readers resolve `cfbSeasons.active` first, so a
// refresh becomes visible only when the pointer flips.

const num = v.union(v.number(), v.null());
const text = v.union(v.string(), v.null());

export const subdivision = v.union(v.literal("fbs"), v.literal("fcs"));
export const record = v.object({
  wins: v.number(),
  losses: v.number(),
  ties: v.number(),
});

/** Missing statistics are null or an absent category. Never zero. */
export const playerStats = v.object({
  passing: v.optional(v.object({ cmp: num, att: num, yds: num, td: num, int: num })),
  rushing: v.optional(v.object({ att: num, yds: num, td: num, long: num })),
  receiving: v.optional(v.object({ rec: num, yds: num, td: num, long: num })),
  defense: v.optional(
    v.object({
      tackles: num,
      solo: num,
      sacks: num,
      tfl: num,
      pd: num,
      hurries: num,
      td: num,
    }),
  ),
  interceptions: v.optional(v.object({ int: num, yds: num, td: num })),
  fumbles: v.optional(v.object({ fum: num, lost: num, rec: num })),
  kicking: v.optional(v.object({ fgm: num, fga: num, long: num, xpm: num, xpa: num, pts: num })),
  punting: v.optional(v.object({ punts: num, yds: num, long: num, in20: num, tb: num })),
  kickReturns: v.optional(v.object({ ret: num, yds: num, td: num, long: num })),
  puntReturns: v.optional(v.object({ ret: num, yds: num, td: num, long: num })),
});

/** One percentile axis: the observed value and its rank among peers (0–100,
 * higher is better already applied). `percentile` is null when unqualified. */
export const spiderAxis = v.object({
  key: v.string(),
  value: num,
  percentile: num,
});

export const scheduleGame = v.object({
  gameId: v.string(),
  date: text,
  week: num,
  seasonType: v.union(v.literal("regular"), v.literal("postseason")),
  site: v.union(v.literal("home"), v.literal("away"), v.literal("neutral")),
  opponentId: v.string(),
  opponent: v.string(),
  /** True when the opponent has its own profile in this season. */
  opponentLinked: v.boolean(),
  rank: num,
  opponentRank: num,
  completed: v.boolean(),
  pointsFor: num,
  pointsAgainst: num,
  result: v.union(v.literal("W"), v.literal("L"), v.literal("T"), v.null()),
  conferenceGame: v.boolean(),
  notes: text,
});

/** Team totals over the games that have an ESPN box score (`games`). */
export const teamTotals = v.object({
  games: v.number(),
  totalYards: num,
  passYards: num,
  rushYards: num,
  firstDowns: num,
  turnovers: num,
  penalties: num,
  penaltyYards: num,
  thirdDownConversions: num,
  thirdDownAttempts: num,
  yardsAllowed: num,
  passYardsAllowed: num,
  rushYardsAllowed: num,
  takeaways: num,
});

export const leaderRow = v.object({
  playerId: v.string(),
  name: v.string(),
  teamId: v.string(),
  team: v.string(),
  position: text,
  games: v.number(),
  value: v.number(),
});
const format = v.union(v.literal("int"), v.literal("dec1"), v.literal("dec2"), v.literal("pct1"));
export const leaderCategory = v.object({
  key: v.string(),
  label: v.string(),
  format,
  minimum: text,
  rows: v.array(leaderRow),
});

export const teamFields = {
  teamId: v.string(),
  name: v.string(),
  mascot: text,
  abbreviation: text,
  logo: text,
  color: text,
  alternateColor: text,
  subdivision,
  conference: v.string(),
  venue: text,
  location: text,
  /** Latest AP rank for the season, when ranked. */
  rank: num,
  overall: record,
  conferenceRecord: record,
  home: record,
  away: record,
  neutral: record,
  pointsFor: v.number(),
  pointsAgainst: v.number(),
  /** Completed games with a known score, and how many have an ESPN box score. */
  games: v.number(),
  boxScoreGames: v.number(),
  schedule: v.array(scheduleGame),
  totals: v.union(teamTotals, v.null()),
  leaders: v.array(leaderCategory),
};
export const team = v.object(teamFields);
export type CfbTeamDoc = Infer<typeof team>;

export const playerFields = {
  playerId: v.string(),
  name: v.string(),
  teamId: v.string(),
  team: v.string(),
  position: text,
  positionName: text,
  /** Peer group for percentiles; `groupInferred` when derived from production. */
  group: text,
  groupInferred: v.boolean(),
  jersey: text,
  height: num,
  weight: num,
  classYear: text,
  hometown: text,
  headshot: text,
  /** Games with at least one box-score line. Zero for roster-only players. */
  games: v.number(),
  teamGames: v.number(),
  stats: playerStats,
  spider: v.array(spiderAxis),
  /** Number of same-group players with any box-score production. */
  peers: v.number(),
};
export const player = v.object(playerFields);
export type CfbPlayerDoc = Infer<typeof player>;

export const pollEntry = v.object({
  rank: v.number(),
  teamId: text,
  name: v.string(),
  record: text,
  points: num,
  firstPlaceVotes: num,
  previousRank: num,
});
export const poll = v.object({
  name: v.string(),
  /** "Final Rankings", "Week 13", … as published by ESPN. */
  label: v.string(),
  final: v.boolean(),
  ranks: v.array(pollEntry),
});

export const standingsTeam = v.object({
  teamId: v.string(),
  name: v.string(),
  abbreviation: text,
  logo: text,
  color: text,
  rank: num,
  overall: record,
  conferenceRecord: record,
  pointsFor: v.number(),
  pointsAgainst: v.number(),
});
export const conference = v.object({
  name: v.string(),
  teams: v.array(standingsTeam),
});
export const overviewFields = {
  poll: v.union(poll, v.null()),
  fbs: v.array(conference),
  fcs: v.array(conference),
  /** Completed FBS games, and how many of them have an ESPN box score. */
  fbsGames: v.number(),
  fbsBoxScoreGames: v.number(),
};
export const overview = v.object(overviewFields);
export type CfbOverviewDoc = Infer<typeof overview>;

export const counts = v.object({ teams: v.number(), players: v.number() });

const generation = v.id("cfbGenerations");

export const cfbTables = {
  cfbSeasons: defineTable({
    season: v.number(),
    active: v.union(generation, v.null()),
    /** Last time upstream was confirmed to match the active generation. */
    checkedAt: v.number(),
  }).index("by_season", ["season"]),
  cfbGenerations: defineTable({
    season: v.number(),
    state: v.union(
      v.literal("writing"),
      v.literal("active"),
      v.literal("retired"),
      v.literal("failed"),
    ),
    /** SHA-256 of the modeled season. Equal fingerprints make a refresh a no-op. */
    fingerprint: v.string(),
    startedAt: v.number(),
    finishedAt: v.union(v.number(), v.null()),
    expected: counts,
    written: counts,
    bytes: v.number(),
  }).index("by_season_and_state", ["season", "state"]),
  cfbOverviews: defineTable({
    generation,
    season: v.number(),
    ...overviewFields,
  }).index("by_generation", ["generation"]),
  cfbLeaders: defineTable({
    generation,
    season: v.number(),
    categories: v.array(leaderCategory),
  }).index("by_generation", ["generation"]),
  cfbTeams: defineTable({ generation, season: v.number(), ...teamFields })
    .index("by_generation_and_team", ["generation", "teamId"])
    .searchIndex("search_name", {
      searchField: "name",
      filterFields: ["generation"],
    }),
  cfbPlayers: defineTable({ generation, season: v.number(), ...playerFields })
    .index("by_generation_and_player", ["generation", "playerId"])
    .index("by_generation_and_team", ["generation", "teamId"])
    .searchIndex("search_name", {
      searchField: "name",
      filterFields: ["generation"],
    }),
};
