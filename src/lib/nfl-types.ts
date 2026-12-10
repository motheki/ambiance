import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
/** Browser-safe projection of published football observations.
 * Null means unavailable, never an inferred zero. Player totals are REG only.
 * Partial coverage is explicit; no independent-source corroboration is implied.
 */
export interface NflDataset {
  schemaVersion: 1;
  season: number;
  seasons: number[];
  updatedAt: string;
  sources: NflSource[];
  players: NflPlayer[];
  teams: NflTeam[];
  games: NflGame[];
  coverage?: Coverage[];
}

/** Directory views never need the full player population or game profiles. */
export interface NflDirectory {
  season: number;
  seasons: number[];
  teams: NflTeam[];
  games: NflGame[];
  coverage: Coverage[];
  sources: NflSource[];
}

export interface SeasonFallback {
  requested: number;
  selected: number;
}

export interface NflPlayer {
  id: string;
  name: string;
  position: string;
  team: string | null;
  jersey: number | null;
  height: string | null;
  weight: number | null;
  college: string | null;
  headshot: string | null;
  status: string | null;
  season: number;
  games: number | null;
  passingYards: number | null;
  passingTds: number | null;
  interceptions: number | null;
  rushingYards: number | null;
  rushingTds: number | null;
  receivingYards: number | null;
  receivingTds: number | null;
  receptions: number | null;
  targets: number | null;
  fantasyPoints: number | null;
  /** Unavailable for incomplete/direct-source projections; never invent a rating. */
  rating: number | null;
  /** Compact, position-relevant REG production for search and team roster rows. */
  summaryMetrics?: FootballMetric[];
}

export interface NflTeam {
  id: string;
  name: string;
  conference: string | null;
  division: string | null;
  logo: string | null;
  abbreviation?: string;
  color?: string | null;
  alternateColor?: string | null;
}

export interface NflGame {
  id: string;
  season: number;
  week: number;
  seasonType: string;
  date: string;
  awayTeam: string;
  homeTeam: string;
  awayScore: number | null;
  homeScore: number | null;
  completed?: boolean;
  status?: string | null;
}

export interface NflSource {
  name: string;
  url: string;
  /** Import observation time, not a claim of upstream last-modified time. */
  retrievedAt: string;
  /** Observed normalized records in the referenced document, not an availability guarantee. */
  rows: number;
  license: string;
}

export interface FootballMetric {
  category: string;
  key: string;
  label: string;
  value: number | null;
  displayValue: string | null;
}
export interface Coverage {
  season: number;
  seasonType: number;
  status: "indexed" | "partial" | "complete" | "empty" | "unsupported" | "unavailable";
  expectedGames: number | null;
  importedGames: number;
  gamesWithBoxscore: number;
  gamesWithPlays: number;
}
export interface PlayerProfile {
  seasonFallback?: SeasonFallback;
  player: NflPlayer;
  seasons: number[];
  /** All observed season projections, newest first; REG counting totals only. */
  seasonStats: NflPlayer[];
  /** Selected-season appearances, including PRE/POST; never summed into REG career totals. */
  gameStats: {
    gameId: string;
    date: string;
    season: number;
    metrics: FootballMetric[];
  }[];
  /** Additive observed REG totals, not a claim of a complete career. */
  careerMetrics: FootballMetric[];
  careerCoverage: "partial";
  /** Server-side only: a season awaits the player's published career record. */
  careerRecord?: "unread";
  metrics: FootballMetric[];
  games: NflGame[];
  coverage: Coverage[];
  sources: NflSource[];
}
export interface TeamProfile {
  seasonFallback?: SeasonFallback;
  seasons?: number[];
  /** Team roster projections can include traded players with only this team's production. */
  rosterStatsScope?: "team" | "season";
  team: NflTeam;
  season: number;
  /** Observed REG records by season, newest first; not complete franchise history. */
  seasonHistory: { season: number; metrics: FootballMetric[] }[];
  historyCoverage: "partial";
  players: NflPlayer[];
  games: NflGame[];
  metrics: FootballMetric[];
  coverage: Coverage[];
  sources: NflSource[];
}
export interface GameProfile {
  game: NflGame;
  teams: NflTeam[];
  playerStats: { player: NflPlayer; metrics: FootballMetric[] }[];
  teamStats: { teamId: string; metrics: FootballMetric[] }[];
  plays: {
    id: string;
    text: string;
    period: number | null;
    clock: string | null;
    scoringPlay: boolean;
  }[];
  /** Play records in this snapshot; zero when detail is omitted, not proof no plays occurred. */
  playCount?: number;
  playDetailAvailable?: boolean;
  nextPlayCursor?: string | null;
  sources: NflSource[];
}
export interface GamePlaysInput {
  id: string;
  cursor?: string;
  limit?: number;
}
export interface GamePlaysPage {
  plays: GameProfile["plays"];
  nextCursor: string | null;
  available: boolean;
}
export interface PlayerSearchInput {
  query: string;
  season?: number;
  team?: string;
  position?: string;
  limit?: number;
  offset?: number;
}
export interface PlayerSearchResult {
  players: NflPlayer[];
  total: number;
  hasMore: boolean;
}

/** Season leaderboards (`football.leaders`) and the home-hub glance
 * (`football.snapshot`), exactly as the Convex queries return them. */
export type NflLeaders = NonNullable<FunctionReturnType<typeof api.football.leaders>>;
export type NflLeaderCategory = NflLeaders["categories"][number];
export type NflLeaderRow = NflLeaderCategory["rows"][number];
export type NflSnapshot = NonNullable<FunctionReturnType<typeof api.football.snapshot>>;
