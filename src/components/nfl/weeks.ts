import type { NflGame } from "@/lib/nfl-types";
import type { NflRound } from "@/components/nfl/playoffs";

export type SeasonWeek = { key: string; type: string; week: number; first: string };
const PHASE_ORDER: Record<string, number> = { PRE: 0, REG: 1, POST: 2 };

export const weekKey = (game: Pick<NflGame, "seasonType" | "week">) =>
  `${game.seasonType}-${game.week}`;

/**
 * "Week 11"; the preseason says so, since week numbers restart, and a playoff
 * week is named for its round when the season's rounds are known.
 */
export function weekName(type: string, week: number, rounds?: Map<number, NflRound> | null) {
  if (type === "PRE") return `Preseason ${week}`;
  if (type === "POST") return rounds?.get(week)?.label ?? `Playoffs ${week}`;
  return `Week ${week}`;
}

/** The weeks these games fall in: preseason, regular season, then playoffs. */
export function seasonWeeks(games: readonly NflGame[]): SeasonWeek[] {
  const weeks = new Map<string, SeasonWeek>();
  for (const game of games) {
    const key = weekKey(game);
    const entry = weeks.get(key);
    if (!entry || game.date < entry.first)
      weeks.set(key, {
        key,
        type: game.seasonType,
        week: game.week,
        first: game.date,
      });
  }
  return [...weeks.values()].sort(
    (a, b) =>
      (PHASE_ORDER[a.type] ?? 3) - (PHASE_ORDER[b.type] ?? 3) ||
      a.week - b.week ||
      a.first.localeCompare(b.first),
  );
}

/** "Sunday, Dec 6" for a day heading; dates are UTC like every kickoff time. */
export function dayLabel(date: string | null) {
  const value = new Date(date ?? "");
  return Number.isNaN(value.getTime())
    ? "Date unavailable"
    : value.toLocaleDateString("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
}
