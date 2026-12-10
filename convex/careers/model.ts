/** A player's career record as the league publishes it: one regular-season
 * line per year. It fills the seasons this site holds a roster for and no box
 * scores (before 1993), where a player page would otherwise show no statistics.
 *
 * This module is the format and its rules only: no database, no network. */
import { v, type Infer } from "convex/values";
import type { FootballMetric, NflPlayer } from "../../src/lib/nfl-types";
import { relevantMetrics } from "../../src/lib/football/position-metrics";
import { metric, passingRating, playerTotals, sumMetrics } from "../nflverse/model_metrics";

/** Bump when the rules below change: every stored record is then read again. */
export const CAREER_VERSION = 1;
/** Seasons from this one on have box scores of their own (see sdv/espn). */
export const CAREER_BEFORE = 1993;
/** The publisher of these records, as a profile credits it. */
export const CAREER_SOURCE = {
  name: "NFL.com",
  url: "https://www.nfl.com/players/",
  license: "NFL.com public player pages (no reuse license stated)",
};
/** The first season the league counted sacks for a defender. */
const DEFENSIVE_SACKS_FROM = 1982;
const FIRST_SEASON = 1920;

export const careerLine = v.object({
  season: v.number(),
  /** Regular-season games played; null when the record does not say. */
  games: v.union(v.number(), v.null()),
  /** Recorded totals by `category/key` (the names of nflverse/model_metrics).
   * A statistic the record does not hold is absent, never zero. */
  stats: v.record(v.string(), v.number()),
});
export type CareerLine = Infer<typeof careerLine>;

type Column = {
  header: string;
  stat: string;
  /** Kept only when this other column of the row is above zero. */
  needs?: string;
  /** Kept only when above zero: the record prints 0 where nothing was counted. */
  positive?: boolean;
  from?: number;
};
/** The additive columns of each table. Rates, longest plays and the counts the
 * league only began keeping later are left out, as are columns whose zeros
 * cannot be told from "not recorded". `gate` is the column that shows a row
 * was recorded at all. */
const TABLES: Record<string, { gate?: string; columns: Column[] }> = {
  Passing: {
    gate: "ATT",
    columns: [
      { header: "ATT", stat: "passing/passingAttempts" },
      { header: "COMP", stat: "passing/completions" },
      { header: "YDS", stat: "passing/passingYards" },
      { header: "TD", stat: "passing/passingTouchdowns" },
      { header: "INT", stat: "passing/interceptions" },
      { header: "SCK", stat: "passing/sacksTaken", positive: true },
      { header: "SCKY", stat: "passing/sackYardsLost", positive: true },
    ],
  },
  Rushing: {
    gate: "ATT",
    columns: [
      { header: "ATT", stat: "rushing/rushingAttempts" },
      { header: "YDS", stat: "rushing/rushingYards" },
      { header: "TD", stat: "rushing/rushingTouchdowns" },
    ],
  },
  Receiving: {
    gate: "REC",
    columns: [
      { header: "REC", stat: "receiving/receptions" },
      { header: "YDS", stat: "receiving/receivingYards" },
      { header: "TD", stat: "receiving/receivingTouchdowns" },
    ],
  },
  "Kick Return": {
    gate: "RET",
    columns: [
      { header: "RET", stat: "returns/kickReturns" },
      { header: "YDS", stat: "returns/kickReturnYards" },
    ],
  },
  "Punt Return": {
    gate: "RET",
    columns: [
      { header: "RET", stat: "returns/puntReturns" },
      { header: "YDS", stat: "returns/puntReturnYards" },
    ],
  },
  Kicking: {
    gate: "FG ATT",
    columns: [
      { header: "FGM", stat: "kicking/fieldGoalsMade" },
      { header: "FG ATT", stat: "kicking/fieldGoalAttempts" },
    ],
  },
  Punting: {
    gate: "PUNTS",
    columns: [
      { header: "PUNTS", stat: "punting/punts" },
      { header: "YDS", stat: "punting/puntYards" },
      { header: "IN 20", stat: "punting/puntsInside20", positive: true },
    ],
  },
  Defense: {
    columns: [
      { header: "Solo", stat: "defensive/soloTackles", positive: true },
      { header: "SCK", stat: "defensive/sacks", positive: true, from: DEFENSIVE_SACKS_FROM },
      { header: "PDEF", stat: "defensive/passesDefended", positive: true },
      { header: "INT", stat: "defensive/defensiveInterceptions", positive: true },
      { header: "YDS", stat: "defensive/interceptionYards", needs: "INT" },
    ],
  },
  Fumbles: {
    columns: [
      { header: "FUM", stat: "fumbles/fumbles", positive: true },
      { header: "LOST", stat: "fumbles/fumblesLost", positive: true },
    ],
  },
};

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function text(markup: string) {
  return markup
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isInteger(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : whole;
    })
    .replace(/\s+/g, " ")
    .trim();
}

export type PageTable = { title: string; headers: string[]; rows: string[][] };
/** Every table of a page with the heading that precedes it. */
export function pageTables(html: string): PageTable[] {
  const tables: PageTable[] = [];
  let title = "";
  for (const match of html.matchAll(
    /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>|<table\b[^>]*>([\s\S]*?)<\/table>/gi,
  )) {
    if (match[2] === undefined) {
      title = text(match[1]);
      continue;
    }
    const rows = [...match[2].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
      [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => text(cell[1])),
    );
    if (rows.length) tables.push({ title, headers: rows[0], rows: rows.slice(1) });
  }
  return tables;
}

/** A printed number; null for a blank or anything that is not one. */
function number(cell: string | undefined) {
  const value = cell?.replace(/,/g, "");
  if (!value || !/^-?\d+(?:\.\d+)?$/.test(value)) return null;
  return Number(value);
}

/** One line per season from a career page's tables, newest first. A player
 * traded in a season has a row for each club: they are added together. */
export function careerLines(tables: readonly PageTable[], lastSeason: number): CareerLine[] {
  const stats = new Map<number, Map<string, number>>();
  const games = new Map<number, Map<string, number>>();
  for (const table of tables) {
    const rules = Object.hasOwn(TABLES, table.title) ? TABLES[table.title] : undefined;
    const at = (header: string) => table.headers.indexOf(header);
    const [year, team, played] = [at("YEAR"), at("TEAM"), at("G")];
    if (!rules || year < 0) continue;
    for (const row of table.rows) {
      const season = /^\d{4}$/.test(row[year] ?? "") ? Number(row[year]) : null;
      if (season === null || season < FIRST_SEASON || season > lastSeason) continue;
      const count = number(row[played]);
      if (count !== null && Number.isInteger(count) && count > 0) {
        const clubs = games.get(season) ?? new Map<string, number>();
        const club = row[team] ?? "";
        clubs.set(club, Math.max(clubs.get(club) ?? 0, count));
        games.set(season, clubs);
      }
      const cell = (header: string) => (at(header) < 0 ? null : number(row[at(header)]));
      for (const column of rules.columns) {
        const value = cell(column.header);
        const needs = column.needs ?? rules.gate;
        if (
          value === null ||
          (column.from !== undefined && season < column.from) ||
          (column.positive && value <= 0) ||
          (needs !== undefined && !((cell(needs) ?? 0) > 0))
        )
          continue;
        const line = stats.get(season) ?? new Map<string, number>();
        line.set(column.stat, (line.get(column.stat) ?? 0) + value);
        stats.set(season, line);
      }
    }
  }
  return [...new Set([...stats.keys(), ...games.keys()])]
    .sort((a, b) => b - a)
    .map((season) => ({
      season,
      games: games.has(season)
        ? [...games.get(season)!.values()].reduce((sum, count) => sum + count, 0)
        : null,
      stats: Object.fromEntries(
        [...(stats.get(season) ?? [])].sort(([a], [b]) => a.localeCompare(b)),
      ),
    }));
}

/** Names compared without case, accents, punctuation or a generational suffix. */
export function nameKey(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(?:jr|sr|ii|iii|iv|v)\b/g, " ")
    .replace(/\s+/g, "");
}

const IMAGE = /\/league\/([a-z0-9]{12,32})(?![a-z0-9])/gi;
/** The image a headshot address names; null when it is not one of the league's. */
export function headshotAsset(url: string | null | undefined) {
  if (!url || !/^https:\/\/static\.www\.nfl\.com\//.test(url)) return null;
  return [...url.matchAll(IMAGE)].at(-1)?.[1].toLowerCase() ?? null;
}

/** Whose career a page records: the name in its title and every image it
 * shows. Null for the page the site serves for a player it does not have. */
export function pageIdentity(html: string) {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const name = title && /^(.+?) Career Stats\b/.exec(text(title[1]))?.[1];
  if (!name || /^player\./i.test(name)) return null;
  return {
    name,
    images: new Set([...html.matchAll(IMAGE)].map((image) => image[1].toLowerCase())),
  };
}

/** A page is a player's own only when it carries their name and the very
 * headshot their roster record does. Two players can share a name, and a
 * headshot image is now and then filed under two people, so it takes both. */
export function samePlayer(
  page: NonNullable<ReturnType<typeof pageIdentity>>,
  player: { name: string; headshot: string },
) {
  return nameKey(page.name) === nameKey(player.name) && page.images.has(player.headshot);
}

/** How many pages one player may cost: namesakes share a name's address and
 * are told apart by a number after it. */
export const MAX_CANDIDATES = 4;
/** The addresses a player's page may have, likeliest first; none for a name
 * that makes no address. */
export function slugCandidates(name: string): string[] {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug || slug.length > 60) return [];
  return Array.from({ length: MAX_CANDIDATES }, (_, i) => (i ? `${slug}-${i + 1}` : slug));
}

/** A season this record may fill: one with a roster entry and no box scores. */
export const fillable = (season: number, games: number | null) =>
  season < CAREER_BEFORE && games === null;

/** What finds a player's page and proves it theirs, from their seasons newest
 * first; null when no season could be filled or nothing could prove a page
 * (no headshot). Every roster entry of a player carries the same image. */
export function careerTarget(
  seasons: readonly { season: number; player: Pick<NflPlayer, "name" | "games" | "headshot"> }[],
) {
  const open = seasons.find((row) => fillable(row.season, row.player.games));
  const headshot = headshotAsset(open?.player.headshot);
  return open && headshot ? { name: open.player.name, headshot } : null;
}

const totalsOf = (line: CareerLine): FootballMetric[] =>
  sumMetrics([
    Object.entries(line.stats).map(([stat, value]) => {
      const [category, key] = stat.split("/");
      return metric(category, key, value);
    }),
  ]);

/** A roster season with the record's line: the season's totals (for career
 * sums), the player as a season row, and the metrics a profile shows. */
export function filledSeason(player: NflPlayer, line: CareerLine) {
  const totals = totalsOf(line);
  return {
    totals,
    player: { ...playerTotals(player, [totals]), games: line.games },
    metrics: relevantMetrics([...totals, ...passingRating([totals])], player.position),
  };
}
