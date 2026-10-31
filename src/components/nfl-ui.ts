import type { CSSProperties } from "react";
import type { NflGame, NflTeam } from "@/lib/nfl-types";

export const PAGE_SIZE = 25;
export function number(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString("en-US", { maximumFractionDigits: 1 })
    : "—";
}
export function hexColor(value?: string | null): string | undefined {
  if (!value) return undefined;
  const hex = value.replace(/^#/, "");
  return /^[a-f\d]{6}$/i.test(hex) ? `#${hex.toUpperCase()}` : undefined;
}
export function teamStyle(team?: NflTeam | null): CSSProperties {
  const color = hexColor(team?.color);
  return color
    ? ({
        "--team-color": color,
        "--team-secondary": hexColor(team?.alternateColor) ?? color,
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
    Number(value) < 1922 ||
    Number(value) > currentYear
  )
    throw new Error("Invalid season");
  return Number(value);
}
export function validId(id: string): boolean {
  return /^(?:\d{1,12}|\d{2}-\d{7}|espn-\d{1,12}|\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3})$/.test(
    id,
  );
}
export function playerHref(id: string, season: number): string {
  return `/players/${encodeURIComponent(id)}?season=${season}`;
}
export function teamHref(id: string, season: number): string {
  return `/teams/${encodeURIComponent(id)}?season=${season}`;
}
export function teamName(id: string, teams: NflTeam[]): string {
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
export function gameStatus(game: NflGame): string {
  return (
    game.status || (game.completed ? "Final" : "Scheduled / status unavailable")
  );
}
export function imageUrl(src: string | null | undefined): string | undefined {
  if (!src) return undefined;
  try {
    const url = new URL(src);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}
export type TrendPoint = { label: string; value: number | null };
export type TrendSeries = { key: string; label: string; points: TrendPoint[] };
export function hasChartData(points: TrendPoint[]): boolean {
  return points.some((p) => p.value !== null && Number.isFinite(p.value));
}
