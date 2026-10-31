import type { NflSource } from "./nfl-types";

export interface QuestionPlayerMatch {
  playerId: string;
  name: string;
  position: string;
  team: string | null;
  season: number;
}

export interface NflQuestionResult {
  kind?: "statistics" | "players";
  scope?: string;
  matches?: QuestionPlayerMatch[];
  title: string;
  season: number;
  metric: { key: string; label: string };
  rows: {
    season?: number;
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

/** Bound untrusted JSON before it becomes links or chart data. */
export function isNflQuestionResult(
  value: unknown,
): value is NflQuestionResult {
  if (!value || typeof value !== "object") return false;
  const data = value as NflQuestionResult;
  const safeId = (id: unknown) =>
    typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  const year = (season: unknown) =>
    typeof season === "number" &&
    Number.isInteger(season) &&
    season >= 1920 &&
    season <= new Date().getUTCFullYear();
  return (
    typeof data.title === "string" &&
    year(data.season) &&
    typeof data.metric?.key === "string" &&
    typeof data.metric.label === "string" &&
    typeof data.explanation === "string" &&
    Array.isArray(data.sources) &&
    (data.scope === undefined || typeof data.scope === "string") &&
    (data.kind === undefined ||
      data.kind === "players" ||
      data.kind === "statistics") &&
    Array.isArray(data.rows) &&
    data.rows.length <= 50 &&
    data.rows.every(
      (row) =>
        row &&
        safeId(row.playerId) &&
        typeof row.name === "string" &&
        (row.team === null || typeof row.team === "string") &&
        typeof row.position === "string" &&
        Number.isFinite(row.value) &&
        Number.isInteger(row.rank) &&
        row.rank > 0 &&
        (row.season === undefined || year(row.season)),
    ) &&
    (data.matches === undefined ||
      (Array.isArray(data.matches) &&
        data.matches.length <= 36 &&
        data.matches.every(
          (player) =>
            player &&
            safeId(player.playerId) &&
            typeof player.name === "string" &&
            typeof player.position === "string" &&
            (player.team === null || typeof player.team === "string") &&
            year(player.season),
        )))
  );
}
