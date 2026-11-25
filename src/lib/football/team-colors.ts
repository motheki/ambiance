/**
 * Chart colors taken from each club's brand colors. sdvplot picks them per
 * theme, so a color always reads on the card it is drawn on and two clubs on
 * one chart stay apart even when their primaries match (two navy teams).
 *
 * Call from server code only: loading a league reads its whole team index.
 */
import {
  loadLeague,
  matchupColorsSync,
  resolveSync,
  setWarningHandler,
} from "@sportsdataverse/sdvplot";
import { teamColorPalette } from "@sportsdataverse/sdvplot/recharts";

export type ColorLeague = "nfl" | "cfb";
/** One color for each theme, as `#rrggbb`. */
export type ThemeColor = { light: string; dark: string };
export type MatchupColors = { home: ThemeColor; away: ThemeColor };

/** The card surface every chart sits on. A test keeps these equal to `--card`. */
export const CHART_SURFACE: ThemeColor = { light: "#f4eadb", dark: "#2c251e" };

// Team ids on this site are ESPN's, in both leagues.
const ESPN = { idSystem: "espn" } as const;

// A club the index does not know is expected here, and handled: no warning.
setWarningHandler(() => {});

/** True when every id is a club the index knows and has a color for. */
async function branded(league: ColorLeague, ids: string[]) {
  const { teams } = await loadLeague(league);
  return resolveSync(ids, league, ESPN).every((id) => {
    const team = id === undefined ? undefined : teams.find((row) => row.team_id === id);
    return Boolean(team?.color_primary ?? team?.color_secondary);
  });
}

/**
 * One club's chart color: its primary where that keeps 3:1 on the card, else
 * its secondary, else the nearest shade that does. Null for an unknown club,
 * which leaves the page on its own fallback.
 */
export async function teamChartColor(
  league: ColorLeague,
  teamId: string | null | undefined,
): Promise<ThemeColor | null> {
  if (!teamId) return null;
  try {
    if (!(await branded(league, [teamId]))) return null;
    const on = (background: string) =>
      teamColorPalette(league, [teamId], { ...ESPN, background })[0];
    return { light: on(CHART_SURFACE.light), dark: on(CHART_SURFACE.dark) };
  } catch {
    return null;
  }
}

/**
 * Colors for the two clubs in one game. The home club keeps its primary when
 * it can; a secondary steps in when the two would look alike. Null unless both
 * clubs are known, so a game never mixes a brand color with a neutral one.
 */
export async function matchupChartColors(
  league: ColorLeague,
  homeId: string | null | undefined,
  awayId: string | null | undefined,
): Promise<MatchupColors | null> {
  if (!homeId || !awayId || homeId === awayId) return null;
  try {
    if (!(await branded(league, [homeId, awayId]))) return null;
    const { light, dark } = matchupColorsSync(homeId, awayId, {
      league,
      ...ESPN,
      theme: CHART_SURFACE,
    });
    return {
      home: { light: light[0], dark: dark[0] },
      away: { light: light[1], dark: dark[1] },
    };
  } catch {
    return null;
  }
}
