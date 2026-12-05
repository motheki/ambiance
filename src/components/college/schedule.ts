import type { CfbWeek } from "@/lib/cfb-types";
import type { CfbDivision } from "@/components/college/playoffs";
import { FIRST_CFP_SEASON } from "@/components/college/playoffs";

export type CfbWeekRef = Pick<CfbWeek, "seasonType" | "week">;
export const sameWeek = (a: CfbWeekRef, b: CfbWeekRef) =>
  a.seasonType === b.seasonType && a.week === b.week;
const day = (value: string | null) => (value ?? "").slice(0, 10);

/**
 * Not played and not past: `today` is the UTC date, as for every kickoff. A
 * game with no date and no score is still to come; an unplayed game of a past
 * date has no result and stays with the results.
 */
export function isUpcomingGame(
  game: {
    completed: boolean;
    date: string | null;
    home: { points: number | null };
    away: { points: number | null };
  },
  today: string,
) {
  return (
    !game.completed &&
    game.home.points === null &&
    game.away.points === null &&
    (game.date === null || day(game.date) >= today)
  );
}

/**
 * Which weeks the games page offers in each section, and the one each opens
 * on. A week being played is in both: its finals under Results, the rest under
 * Upcoming. `week` is the address's `?week=`; it selects the upcoming week when
 * that week has no result yet, so a link to a future week still lands on it.
 */
export function cfbGamesPlan(
  weeks: readonly CfbWeek[],
  today: string,
  requested: { week?: CfbWeekRef; upcoming?: CfbWeekRef } = {},
) {
  const resultWeeks = weeks.filter(
    (week) => week.completed > 0 || (week.end !== null && day(week.end) < today),
  );
  const upcomingWeeks = weeks.filter(
    (week) => week.completed < week.games && week.end !== null && day(week.end) >= today,
  );
  const pick = (list: readonly CfbWeek[], ref?: CfbWeekRef) =>
    ref && list.find((week) => sameWeek(week, ref));
  return {
    resultWeeks,
    upcomingWeeks,
    results:
      pick(resultWeeks, requested.week) ??
      resultWeeks.filter((week) => week.completed > 0).at(-1) ??
      resultWeeks.at(-1) ??
      null,
    upcoming:
      pick(upcomingWeeks, requested.upcoming) ??
      pick(upcomingWeeks, requested.week) ??
      upcomingWeeks[0] ??
      null,
  };
}

/**
 * The weeks that can hold a subdivision's playoff games. The FBS playoff is
 * all postseason; the FCS Championship starts in the last regular-season weeks.
 */
export function cfbBracketWeeks(
  weeks: readonly CfbWeek[],
  division: CfbDivision,
  season: number,
): CfbWeek[] {
  if (division === "fbs")
    return season < FIRST_CFP_SEASON
      ? []
      : weeks.filter((week) => week.seasonType === "postseason");
  return weeks.filter(
    (week) => week.seasonType === "postseason" || day(week.end) >= `${season}-11-22`,
  );
}
