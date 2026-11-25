/**
 * Shared by the server-rendered insight panels and the client chart. Inside a
 * `.team-pair` these are the two clubs' colors; elsewhere, the neutral pair.
 */
export const HOME_COLOR = "var(--home-chart, var(--chart-1))";
export const AWAY_COLOR = "var(--away-chart, var(--chart-4))";

export function periodName(period: number | null, periods = 4) {
  if (period === null) return "Pre-game";
  return period <= periods ? `Q${period}` : period === periods + 1 ? "OT" : `${period - periods}OT`;
}
