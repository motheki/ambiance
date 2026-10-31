/** Public, browser-safe v1 contract. Only NFLverse sports data; no account/draft fields.
 * Null means unavailable, not zero. Stats and ratings are REGULAR-SEASON totals.
 * This is a bounded informational projection, not Python/Polars nflreadpy parity.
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
  /** Position-specific production percentile, NOT an official NFL passer rating.
   * Eligible: QB/RB/WR/TE, >=3 stat-recorded REG games, non-null fantasyPoints.
   * Score = NFLverse standard (non-PPR) fantasy_points season total.
   * Within this season and exact position: 100*(midrank-1)/(N-1), rounded to 1dp.
   * Midrank is the mean of tied 1-based ascending ranks; denominator N is ALL
   * eligible players at that position in the published season (not a UI filter).
   * N<2, other positions, or insufficient/unavailable stats => null.
   * Cumulative production favors availability; it is not ability or efficiency.
   */
  rating: number | null;
}

export interface NflTeam {
  id: string;
  name: string;
  conference: string | null;
  division: string | null;
  logo: string | null;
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
}

export interface NflSource {
  name: string;
  url: string;
  /** Import observation time, not a claim of upstream last-modified time. */
  retrievedAt: string;
  /** Native raw rows landed: season-filtered for rosters/stats/schedules;
   * global for players/teams. Includes upstream null-ID stats buckets, which
   * are excluded from players. Teams are canonicalized to remove aliases.
   */
  rows: number;
  license: string;
}
