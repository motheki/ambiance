/** Game insights: in-game win probability and betting lines, modeled from an
 * ESPN game summary and its odds feed. Pure and runtime-neutral so it is
 * testable without the Node-only acquisition layer. */
import { v, type Infer } from "convex/values";

const num = v.union(v.number(), v.null());
const text = v.union(v.string(), v.null());

export const league = v.union(v.literal("nfl"), v.literal("cfb"));
export type League = Infer<typeof league>;

/** One play's home-team win probability (0–1) and the state after it. */
export const winPoint = v.object({
  period: num,
  clock: text,
  home: v.number(),
  homeScore: num,
  awayScore: num,
  text: text,
});
export type WinPoint = Infer<typeof winPoint>;

/** One sportsbook's pre-game line. Spreads are from the home team's side
 * (negative: home favored). Moneylines are American odds. */
export const bettingLine = v.object({
  provider: v.string(),
  details: text,
  spread: num,
  total: num,
  homeMoneyline: num,
  awayMoneyline: num,
  openSpread: num,
  openTotal: num,
  openHomeMoneyline: num,
  openAwayMoneyline: num,
});
export type BettingLine = Infer<typeof bettingLine>;

export const insight = v.object({
  winProbability: v.array(winPoint),
  lines: v.array(bettingLine),
});
export type Insight = Infer<typeof insight>;

/** Upper bound on charted points; a game has ~150–250 plays. */
export const MAX_POINTS = 400;
/** Play text is a tooltip, not a transcript. */
const MAX_TEXT = 140;
const MAX_LINES = 6;

type Json = Record<string, unknown>;
const object = (value: unknown): Json | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const string = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const finite = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const path = (value: unknown, ...keys: string[]): unknown => {
  let current = value;
  for (const key of keys) current = object(current)?.[key];
  return current;
};

/** American odds or a line as ESPN prints it: -3.5, "+150", "o47.5", "EVEN". */
export function oddsNumber(value: unknown): number | null {
  const direct = finite(value);
  if (direct !== null) return direct;
  const raw = string(value);
  if (!raw) return null;
  if (/^even$/i.test(raw)) return 100;
  if (/^pk$/i.test(raw)) return 0;
  const match = /^[ou]?([+-]?\d+(?:\.\d+)?)$/i.exec(raw);
  return match ? Number(match[1]) : null;
}

/** Every play of a summary by id, in game order. */
function plays(summary: Json) {
  const byId = new Map<string, Json>();
  const drives = object(summary.drives);
  for (const drive of [...array(drives?.previous), drives?.current]) {
    for (const play of array(object(drive)?.plays)) {
      const row = object(play);
      const id = string(row?.id) ?? (finite(row?.id) !== null ? String(row!.id) : null);
      if (row && id) byId.set(id, row);
    }
  }
  return byId;
}

function thin<T>(points: T[], max = MAX_POINTS): T[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]);
}

/** Win probability after each play. Points whose play is not in the summary
 * keep the previous play's period, clock and score. */
export function modelWinProbability(payload: unknown): WinPoint[] {
  const summary = object(payload);
  if (!summary) return [];
  const byId = plays(summary);
  const points: WinPoint[] = [];
  let last: Omit<WinPoint, "home" | "text"> = {
    period: null,
    clock: null,
    homeScore: null,
    awayScore: null,
  };
  for (const entry of array(summary.winprobability)) {
    const row = object(entry);
    const home = finite(row?.homeWinPercentage);
    if (home === null || home < 0 || home > 1) continue;
    const play = byId.get(String(row?.playId ?? ""));
    if (play) {
      last = {
        period: finite(path(play, "period", "number")) ?? last.period,
        clock: string(path(play, "clock", "displayValue")) ?? last.clock,
        homeScore: finite(play.homeScore) ?? last.homeScore,
        awayScore: finite(play.awayScore) ?? last.awayScore,
      };
    }
    const description = play ? string(play.text) : null;
    points.push({
      ...last,
      home: Math.round(home * 10000) / 10000,
      text:
        description && description.length > MAX_TEXT
          ? `${description.slice(0, MAX_TEXT - 1)}…`
          : description,
    });
  }
  return thin(points);
}

function modelLine(entry: unknown): BettingLine | null {
  const item = object(entry);
  const provider = string(path(item, "provider", "name"));
  if (!item || !provider) return null;
  const home = object(item.homeTeamOdds);
  const away = object(item.awayTeamOdds);
  const line: BettingLine = {
    provider,
    details: string(item.details),
    spread: oddsNumber(item.spread),
    total: oddsNumber(item.overUnder),
    homeMoneyline: oddsNumber(home?.moneyLine),
    awayMoneyline: oddsNumber(away?.moneyLine),
    openSpread:
      oddsNumber(path(home, "open", "pointSpread", "american")) ??
      oddsNumber(path(item, "pointSpread", "home", "open", "line")),
    openTotal:
      oddsNumber(path(item, "open", "total", "american")) ??
      oddsNumber(path(item, "total", "over", "open", "line")),
    openHomeMoneyline:
      oddsNumber(path(home, "open", "moneyLine", "american")) ??
      oddsNumber(path(item, "moneyline", "home", "open", "odds")),
    openAwayMoneyline:
      oddsNumber(path(away, "open", "moneyLine", "american")) ??
      oddsNumber(path(item, "moneyline", "away", "open", "odds")),
  };
  return Object.values(line).filter((value) => value !== null).length > 1 ? line : null;
}

/** Pre-game lines, one per sportsbook. In-play ("live") markets move with the
 * score and are not a game's line. Accepts the core odds feed (`{ items }`) or a
 * summary's `pickcenter` array. */
export function modelLines(...sources: unknown[]): BettingLine[] {
  const lines: BettingLine[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    const items = Array.isArray(source) ? source : array(object(source)?.items);
    for (const item of items) {
      const line = modelLine(item);
      if (!line || /live/i.test(line.provider)) continue;
      const key = line.provider.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(line);
    }
  }
  return lines.slice(0, MAX_LINES);
}

/** Null when ESPN holds neither for the game. */
export function modelInsight(summary: unknown, odds: unknown): Insight | null {
  const winProbability = modelWinProbability(summary);
  const lines = modelLines(odds, object(summary)?.pickcenter);
  return winProbability.length || lines.length ? { winProbability, lines } : null;
}

/** Eastern calendar day (YYYYMMDD) of a stored kickoff, for ESPN's scoreboard. */
export function scoreboardDay(date: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date.replaceAll("-", "");
  const instant = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(date) ? date : `${date}Z`);
  if (!Number.isFinite(instant)) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}${parts.month}${parts.day}`;
}

/** How long a stored result stands before ESPN is asked again (ms). A finished
 * game's record no longer changes; an upcoming one's lines and an in-progress
 * one's probabilities do. */
export function insightTtl(final: boolean, found: boolean) {
  if (final) return found ? 30 * 86_400_000 : 7 * 86_400_000;
  return found ? 10 * 60_000 : 30 * 60_000;
}
