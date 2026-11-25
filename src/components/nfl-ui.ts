import type { CSSProperties } from "react";
import type { NflGame, NflTeam } from "@/lib/nfl-types";
import type { MatchupColors, ThemeColor } from "@/lib/football/team-colors";
import { isFootballId } from "@/lib/football/ids";
import { formatNumber } from "@/lib/format";
import { safeImageUrl } from "@/components/data/image-url";

export const PAGE_SIZE = 25;
/** Positions the player index files players under, most common first. */
export const POSITIONS = [
  "QB",
  "RB",
  "WR",
  "TE",
  "OL",
  "DL",
  "LB",
  "DB",
  "K",
  "P",
  "LS",
  "FB",
  "CB",
  "S",
  "SAF",
  "FS",
  "SS",
  "ILB",
  "OLB",
  "MLB",
  "DE",
  "DT",
  "NT",
  "EDGE",
  "OT",
  "OG",
  "T",
  "G",
  "C",
  "KR",
  "PR",
  "SPEC",
];
export { formatNumber as number } from "@/lib/format";

export function height(value?: string | number | null): string | null {
  if (value === null || value === undefined || value === "") return null;
  const raw = String(value).trim();
  let inches: number;
  const feet = /^(\d+(?:\.\d+)?)\s*(?:ft|['′-])\s*(\d+(?:\.\d+)?)\s*(?:in|["″])?$/i.exec(raw);
  if (feet) inches = Number(feet[1]) * 12 + Number(feet[2]);
  else if (/^\d+(?:\.\d+)?\s*(?:in(?:ches)?|["″])?$/i.test(raw)) inches = Number.parseFloat(raw);
  else return null;
  if (!Number.isFinite(inches) || inches < 48 || inches > 96) return null;
  // Round the total before splitting so 71.999999 becomes 6′ 0″, not 5′ 12″.
  const rounded = Math.round(inches * 100) / 100;
  return `${Math.floor(rounded / 12)}′ ${formatNumber(rounded % 12)}″`;
}
export function hexColor(value?: string | null): string | undefined {
  if (!value) return undefined;
  const hex = value.replace(/^#/, "");
  return /^[a-f\d]{6}$/i.test(hex) ? `#${hex.toUpperCase()}` : undefined;
}
/** The per-theme chart color picked for a club, for a `.team-brand` surface. */
export function chartStyle(chart?: ThemeColor | null): CSSProperties {
  const light = hexColor(chart?.light);
  const dark = hexColor(chart?.dark);
  return light && dark ? ({ "--team-light": light, "--team-dark": dark } as CSSProperties) : {};
}
export function teamStyle(team?: NflTeam | null, chart?: ThemeColor | null): CSSProperties {
  const color = hexColor(team?.color);
  return {
    ...(color && {
      "--team-color": color,
      "--team-secondary": hexColor(team?.alternateColor) ?? color,
    }),
    ...chartStyle(chart),
  } as CSSProperties;
}
/** Both clubs' chart colors for a `.team-pair`; without them it stays neutral. */
export function matchupStyle(colors?: MatchupColors | null): CSSProperties {
  const sides = colors
    ? [
        hexColor(colors.home.light),
        hexColor(colors.home.dark),
        hexColor(colors.away.light),
        hexColor(colors.away.dark),
      ]
    : [];
  const [homeLight, homeDark, awayLight, awayDark] = sides;
  return homeLight && homeDark && awayLight && awayDark
    ? ({
        "--home-light": homeLight,
        "--home-dark": homeDark,
        "--away-light": awayLight,
        "--away-dark": awayDark,
      } as CSSProperties)
    : {};
}
export function seasonValue(
  value: string | string[] | undefined,
  currentYear: number,
): number | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== "string" ||
    !/^\d{4}$/.test(value) ||
    Number(value) < 1920 ||
    Number(value) > currentYear
  )
    throw new Error("Invalid season");
  return Number(value);
}
export function validId(id: string): boolean {
  return isFootballId(id);
}
export function playerHref(id: string, season?: number): string {
  return withSeason(`/nfl/players/${encodeURIComponent(id)}`, season);
}
export function teamHref(id: string, season?: number): string {
  return withSeason(`/nfl/teams/${encodeURIComponent(id)}`, season);
}
export function gameHref(id: string): string {
  return `/nfl/games/${encodeURIComponent(id)}`;
}
/** An NFL section index (players, teams, games, leaders), keeping the season. */
export function nflHref(section: "" | "players" | "teams" | "games" | "leaders", season?: number) {
  return withSeason(section ? `/nfl/${section}` : "/nfl", season);
}
function withSeason(path: string, season?: number) {
  return season === undefined ? path : `${path}?season=${season}`;
}
export function teamName(id: string, teams: Pick<NflTeam, "id" | "name">[]): string {
  return teams.find((t) => t.id === id)?.name ?? `Team ${id}`;
}
export function gameDate(date: string): string {
  const value = new Date(date);
  return Number.isNaN(value.getTime())
    ? "Date unavailable"
    : value.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      });
}
export function gameWeekLabel(type: string, week: number): string {
  const phase =
    ({ PRE: "Preseason", REG: "Regular season", POST: "Playoffs" } as Record<string, string>)[
      type
    ] ?? type;
  return `${phase} · Week ${week}`;
}
export function gameStatus(game: NflGame): string {
  return game.status || (game.completed ? "Final" : "Scheduled / status unavailable");
}
export function imageUrl(src: string | null | undefined): string | undefined {
  return safeImageUrl(src);
}
