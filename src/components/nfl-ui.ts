import type { CSSProperties } from "react";
import type { NflGame, NflTeam } from "@/lib/nfl-types";
import { isFootballId } from "@/lib/football/ids";

export const PAGE_SIZE = 25;
const statisticFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});
export function number(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? statisticFormatter.format(Math.abs(value) < 0.005 ? 0 : value)
    : "—";
}
export function metricNumber(
  value: number | null | undefined,
  display?: string | null,
): string {
  if (typeof value === "number" && Number.isFinite(value))
    return `${number(value)}${display?.trim().endsWith("%") ? "%" : ""}`;
  if (!display) return "—";
  const normalized = display.trim().replaceAll(",", "");
  const numeric = /^(-?\d+(?:\.\d+)?)\s*(%)?$/.exec(normalized);
  if (numeric) return `${number(Number(numeric[1]))}${numeric[2] ?? ""}`;
  if (/^(?:NaN|[-+]?Infinity)$/i.test(normalized)) return "—";
  return display.replace(/-?\d+\.\d+/g, (token) => number(Number(token)));
}

export function height(value?: string | number | null): string | null {
  if (value === null || value === undefined || value === "") return null;
  const raw = String(value).trim();
  let inches: number;
  const feet =
    /^(\d+(?:\.\d+)?)\s*(?:ft|['′-])\s*(\d+(?:\.\d+)?)\s*(?:in|["″])?$/i.exec(
      raw,
    );
  if (feet) inches = Number(feet[1]) * 12 + Number(feet[2]);
  else if (/^\d+(?:\.\d+)?\s*(?:in(?:ches)?|["″])?$/i.test(raw))
    inches = Number.parseFloat(raw);
  else return null;
  if (!Number.isFinite(inches) || inches < 48 || inches > 96) return null;
  // Round the total before splitting so 71.999999 becomes 6′ 0″, not 5′ 12″.
  const rounded = Math.round(inches * 100) / 100;
  return `${Math.floor(rounded / 12)}′ ${number(rounded % 12)}″`;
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
    Number(value) < 1920 ||
    Number(value) > currentYear
  )
    throw new Error("Invalid season");
  return Number(value);
}
export function validId(id: string): boolean {
  return isFootballId(id);
}
export function playerHref(id: string, season: number): string {
  return `/players/${encodeURIComponent(id)}?season=${season}`;
}
export function teamHref(id: string, season: number): string {
  return `/teams/${encodeURIComponent(id)}?season=${season}`;
}
export function teamName(
  id: string,
  teams: Pick<NflTeam, "id" | "name">[],
): string {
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
    (
      { PRE: "Preseason", REG: "Regular season", POST: "Playoffs" } as Record<
        string,
        string
      >
    )[type] ?? type;
  return `${phase} · Week ${week}`;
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
