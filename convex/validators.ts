import { v } from "convex/values";

const text = v.union(v.string(), v.null());
const number = v.union(v.number(), v.null());
export const metric = v.object({
  category: v.string(),
  key: v.string(),
  label: v.string(),
  value: number,
  displayValue: text,
});
export const source = v.object({
  name: v.string(),
  url: v.string(),
  retrievedAt: v.string(),
  rows: v.number(),
  license: v.string(),
});
export const coverage = v.object({
  season: v.number(),
  seasonType: v.number(),
  status: v.union(
    ...(["indexed", "partial", "complete", "empty", "unsupported", "unavailable"] as const).map(
      (s) => v.literal(s),
    ),
  ),
  expectedGames: number,
  importedGames: v.number(),
  gamesWithBoxscore: v.number(),
  gamesWithPlays: v.number(),
  playDetailAvailable: v.optional(v.boolean()),
});
export const player = v.object({
  id: v.string(),
  name: v.string(),
  position: v.string(),
  team: text,
  jersey: number,
  height: text,
  weight: number,
  college: text,
  headshot: text,
  status: text,
  season: v.number(),
  games: number,
  passingYards: number,
  passingTds: number,
  interceptions: number,
  rushingYards: number,
  rushingTds: number,
  receivingYards: number,
  receivingTds: number,
  receptions: number,
  targets: number,
  fantasyPoints: number,
  rating: number,
  summaryMetrics: v.optional(v.array(metric)),
});
export const team = v.object({
  id: v.string(),
  name: v.string(),
  conference: text,
  division: text,
  logo: text,
  abbreviation: v.optional(v.string()),
  color: v.optional(text),
  alternateColor: v.optional(text),
});
export const game = v.object({
  id: v.string(),
  season: v.number(),
  week: v.number(),
  seasonType: v.string(),
  date: v.string(),
  awayTeam: v.string(),
  homeTeam: v.string(),
  awayScore: number,
  homeScore: number,
  completed: v.optional(v.boolean()),
  status: v.optional(text),
});
export const gameProfile = v.object({
  game,
  teams: v.array(team),
  playerStats: v.array(v.object({ player, metrics: v.array(metric) })),
  teamStats: v.array(v.object({ teamId: v.string(), metrics: v.array(metric) })),
  plays: v.array(
    v.object({
      id: v.string(),
      text: v.string(),
      period: number,
      clock: text,
      scoringPlay: v.boolean(),
    }),
  ),
  sources: v.array(source),
  playCount: v.optional(v.number()),
  playDetailAvailable: v.optional(v.boolean()),
  nextPlayCursor: v.optional(v.union(v.string(), v.null())),
});
export const gameStats = v.object({
  gameId: v.string(),
  date: v.string(),
  season: v.number(),
  metrics: v.array(metric),
});
export const fallback = v.optional(v.object({ requested: v.number(), selected: v.number() }));
export const playerProfile = v.object({
  player,
  seasonFallback: fallback,
  seasons: v.array(v.number()),
  seasonStats: v.array(player),
  gameStats: v.array(gameStats),
  careerMetrics: v.array(metric),
  careerCoverage: v.literal("partial"),
  // Set while a season without statistics awaits the player's published career
  // record (careers/fetch): the caller asks for it once and reads again.
  careerRecord: v.optional(v.literal("unread")),
  metrics: v.array(metric),
  games: v.array(game),
  coverage: v.array(coverage),
  sources: v.array(source),
});
export const teamProfile = v.object({
  team,
  season: v.number(),
  seasons: v.optional(v.array(v.number())),
  seasonFallback: fallback,
  rosterStatsScope: v.optional(v.union(v.literal("team"), v.literal("season"))),
  seasonHistory: v.array(v.object({ season: v.number(), metrics: v.array(metric) })),
  historyCoverage: v.literal("partial"),
  players: v.array(player),
  games: v.array(game),
  metrics: v.array(metric),
  coverage: v.array(coverage),
  sources: v.array(source),
});
export const directory = v.object({
  season: v.number(),
  seasons: v.array(v.number()),
  teams: v.array(team),
  games: v.array(game),
  coverage: v.array(coverage),
  sources: v.array(source),
});
export const dataset = directory.extend({
  schemaVersion: v.literal(1),
  updatedAt: v.string(),
  players: v.array(player),
});
export const searchResult = v.object({
  players: v.array(player),
  total: v.number(),
  hasMore: v.boolean(),
});
