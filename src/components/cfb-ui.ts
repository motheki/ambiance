import type { CSSProperties } from "react";
import { hexColor } from "@/components/nfl-ui";
import { isCfbSeason } from "@/lib/cfb/season";
import type { CfbRecord } from "@/lib/cfb-types";

export function cfbHref(season: number, path = ""): string {
  return `/college${path}?season=${season}`;
}
export type CfbSection = "" | "players" | "teams" | "games" | "leaders";
/** A section of the college league, keeping the season and any extra filters. */
export function cfbSectionHref(
  section: CfbSection,
  season?: number | null,
  params: Record<string, string | number | null | undefined> = {},
): string {
  const search = new URLSearchParams();
  if (season) search.set("season", String(season));
  for (const [key, value] of Object.entries(params))
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  const query = search.toString();
  return `/college${section ? `/${section}` : ""}${query ? `?${query}` : ""}`;
}
export function cfbGameHref(id: string): string {
  return `/college/games/${encodeURIComponent(id)}`;
}
/** ESPN's logo for a numeric team id; anything else has no logo. */
export function cfbLogo(teamId: string | null | undefined): string | null {
  return teamId && /^\d{1,12}$/.test(teamId)
    ? `https://a.espncdn.com/i/teamlogos/ncaa/500/${teamId}.png`
    : null;
}
export function cfbTeamHref(id: string, season: number): string {
  return cfbHref(season, `/teams/${encodeURIComponent(id)}`);
}
export function cfbPlayerHref(id: string, season: number): string {
  return cfbHref(season, `/players/${encodeURIComponent(id)}`);
}
/** Throws for anything but an absent or valid `?season=`. */
export function cfbSeasonValue(value: string | string[] | undefined, now = new Date()) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^\d{4}$/.test(value) || !isCfbSeason(Number(value), now))
    throw new Error("Invalid season");
  return Number(value);
}
export function isCfbId(id: string): boolean {
  return /^\d{1,12}$/.test(id);
}
/** "12-2", or "9-3-1" when the record includes ties. */
export function recordText(record: CfbRecord): string {
  return `${record.wins}-${record.losses}${record.ties ? `-${record.ties}` : ""}`;
}
/** An empty record is unknown, not 0-0. */
export function recordOrDash(record: CfbRecord): string {
  return record.wins + record.losses + record.ties ? recordText(record) : "—";
}
export function cfbTeamStyle(
  team?: { color: string | null; alternateColor?: string | null } | null,
) {
  const color = hexColor(team?.color);
  return color
    ? ({
        "--team-color": color,
        "--team-secondary": hexColor(team?.alternateColor) ?? color,
      } as CSSProperties)
    : {};
}
/** Locale-independent UTC timestamp, e.g. "2026-11-24 11:30 UTC". */
export function retrievedText(retrievedAt: number): string {
  return `${new Date(retrievedAt).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}
/** "Week 13"; the postseason says so, since its week numbers restart. */
export function cfbWeekName(seasonType: "regular" | "postseason", week: number): string {
  if (seasonType === "postseason") return week > 1 ? `Postseason ${week}` : "Postseason";
  return `Week ${week}`;
}
/** The `week` query value: "13" in the regular season, "post-1" after it. */
export function cfbWeekParam(seasonType: "regular" | "postseason", week: number): string {
  return seasonType === "postseason" ? `post-${week}` : String(week);
}
export function parseCfbWeek(
  value: string,
): { seasonType: "regular" | "postseason"; week: number } | undefined {
  const match = /^(post-)?(\d{1,2})$/.exec(value);
  if (!match || Number(match[2]) > 30) return undefined;
  return { seasonType: match[1] ? "postseason" : "regular", week: Number(match[2]) };
}
