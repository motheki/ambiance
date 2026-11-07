import type {
  Coverage,
  FootballMetric,
  NflGame,
  NflPlayer,
  NflSource,
} from "./nfl-types";
export interface SeasonView {
  season: number;
  sources: NflSource[];
  coverage: Coverage[];
  updatedAt: string;
}
export interface PlayerHistoryView {
  seasonStats: NflPlayer[];
  careerMetrics: FootballMetric[];
}
export interface PlayerDetailView {
  metrics: FootballMetric[];
  gameStats: {
    gameId: string;
    date: string;
    season: number;
    metrics: FootballMetric[];
  }[];
  games: NflGame[];
  sources: NflSource[];
}
export interface StatisticRow {
  playerId: string;
  name: string;
  position: string;
  team: string | null;
  season: number;
  value: number;
  perGame: number | null;
  qualified: boolean;
}
export const compactName = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
export const statisticsKey = (
  metric: string,
  season: number,
  seasonType: number,
  team = "",
) => `statistics/${metric}/${seasonType}/${season}/${team || "all"}`;
