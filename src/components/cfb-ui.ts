import type { CSSProperties } from "react";
import { hexColor } from "@/components/nfl-ui";
import { isCfbSeason } from "@/lib/cfb/season";
import type { CfbRecord } from "@/lib/cfb-types";

export function cfbHref(season: number, path = ""): string {
  return `/college${path}?season=${season}`;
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
