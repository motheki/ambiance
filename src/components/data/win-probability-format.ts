/** Shared by the server-rendered insight panels and the client chart. */
export const HOME_COLOR = "var(--chart-1)";
export const AWAY_COLOR = "var(--chart-4)";

export function periodName(period: number | null, periods = 4) {
  if (period === null) return "Pre-game";
  return period <= periods ? `Q${period}` : period === periods + 1 ? "OT" : `${period - periods}OT`;
}
