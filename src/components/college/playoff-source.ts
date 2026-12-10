import { cfbBracket, type CfbDivision } from "@/components/college/playoffs";
import { cfbBracketWeeks } from "@/components/college/schedule";
import { getCfbScoreboard } from "@/lib/cfb-server";
import type { CfbWeeks } from "@/lib/cfb-types";

/**
 * A season's playoff bracket, read from the weeks that can hold its games.
 * Null before the field is set, and when those weeks cannot be read: the
 * bracket is an addition to a page, never a reason for it to fail.
 */
export async function getCfbBracket(schedule: CfbWeeks, division: CfbDivision) {
  const { season } = schedule;
  const late = await Promise.all(
    cfbBracketWeeks(schedule.weeks, division, season).map((week) =>
      getCfbScoreboard({
        season,
        seasonType: week.seasonType,
        week: week.week,
        subdivision: division,
      }),
    ),
  ).catch(() => null);
  // Only the newest season can still be waiting for its playoff games.
  const current = season === Math.max(...schedule.seasons);
  return (
    late &&
    cfbBracket(
      late.flatMap((week) => week?.games ?? []),
      division,
      season,
      current,
      schedule.seeds,
    )
  );
}
