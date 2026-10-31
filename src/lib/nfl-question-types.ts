import type { NflSource } from "./nfl-types";

export interface NflQuestionResult {
  title: string;
  season: number;
  metric: { key: string; label: string };
  rows: {
    playerId: string;
    name: string;
    team: string | null;
    position: string;
    value: number;
    rank: number;
  }[];
  explanation: string;
  sources: NflSource[];
}
