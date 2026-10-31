/** Narrow TypeScript equivalents of nflreadpy's public NFLverse loaders.
 * Verified against nflverse/nflreadpy e7e87b2ef626b8672279db25432b1554ee13348a
 * and live release schemas on 2026-10-31. No Python, Polars, disk cache,
 * all-seasons boolean expansion, name cleaning, or full-package parity.
 * NGS is ONE multi-season asset, filtered in SQL (not ngs_passing_YEAR).
 * URL builders do not promise an asset exists; 404 is not an empty season.
 * Only core loaders are imported/published by this app. PBP, snaps, weekly
 * rosters, team stats and NGS are reusable query plans, not browser payloads.
 */
export const NFLVERSE_BASE =
  "https://github.com/nflverse/nflverse-data/releases/download/";
export const NFL_LICENSE =
  "CC-BY-4.0 — NFLverse; https://creativecommons.org/licenses/by/4.0/ (logos/headshots retain third-party rights)";
export const NFL_APP_SEASONS = [2025, 2026] as const;
export const MAX_NFL_PLAYERS = 4000;
export const MAX_NFL_BYTES = 4 * 1024 * 1024;

export class NflError extends Error {
  constructor(
    public readonly code: string,
    public readonly status = 503,
  ) {
    super(
      code === "INVALID_SEASON"
        ? "Use an available four-digit NFL season."
        : code === "IMPORT_CONFLICT"
          ? "An NFL import is active or this run is stale."
          : code === "INVALID_IMPORT"
            ? "Invalid NFL import arguments or source data."
            : "NFL data is temporarily unavailable.",
    );
    this.name = "NflError";
  }
}

/** Bounded application seasons, not an inference that every year has data. */
export function validateNflSeason(season: unknown): number {
  if (typeof season !== "number" || !NFL_APP_SEASONS.some((s) => s === season))
    throw new NflError("INVALID_SEASON", 400);
  return season;
}
export function parseNflSeason(params: URLSearchParams): number | undefined {
  if (
    [...params.keys()].some((key) => key !== "season") ||
    params.getAll("season").length > 1
  )
    throw new NflError("INVALID_SEASON", 400);
  const value = params.get("season");
  if (value === null) return undefined;
  if (!/^\d{4}$/.test(value)) throw new NflError("INVALID_SEASON", 400);
  return validateNflSeason(Number(value));
}

export const NFL_CATALOG = {
  players: { tag: "players", file: "players", firstSeason: null },
  rosters: { tag: "rosters", file: "roster", firstSeason: 1920 },
  schedules: { tag: "schedules", file: "games", firstSeason: 1999 },
  teams: { tag: "teams", file: "teams_colors_logos", firstSeason: null },
  player_stats: {
    tag: "stats_player",
    file: "stats_player",
    firstSeason: 1999,
  },
  team_stats: { tag: "stats_team", file: "stats_team", firstSeason: 1999 },
  pbp: { tag: "pbp", file: "play_by_play", firstSeason: 1999 },
  snap_counts: { tag: "snap_counts", file: "snap_counts", firstSeason: 2012 },
  nextgen_stats: { tag: "nextgen_stats", file: "ngs", firstSeason: 2016 },
  weekly_rosters: {
    tag: "weekly_rosters",
    file: "roster_weekly",
    firstSeason: 2002,
  },
} as const;
export type NflLoader = keyof typeof NFL_CATALOG;
export type NflFormat = "parquet" | "csv";
export interface NflLoadOptions {
  season?: number;
  format?: NflFormat;
  summaryLevel?: "week" | "reg" | "post" | "reg+post";
  statType?: "passing" | "rushing" | "receiving";
}
export interface NflLoadPlan {
  name: NflLoader;
  url: string;
  season?: number;
  format: NflFormat;
  sql: string;
}

export function nflLoadPlan(
  name: NflLoader,
  options: NflLoadOptions = {},
): NflLoadPlan {
  if (!Object.hasOwn(NFL_CATALOG, name))
    throw new NflError("INVALID_IMPORT", 400);
  const entry = NFL_CATALOG[name];
  const { season } = options;
  const format = options.format ?? "parquet";
  if (!["parquet", "csv"].includes(format))
    throw new NflError("INVALID_IMPORT", 400);
  if (
    entry.firstSeason !== null &&
    (!Number.isInteger(season) ||
      season! < entry.firstSeason ||
      season! > new Date().getUTCFullYear())
  )
    throw new NflError("INVALID_SEASON", 400);
  if (entry.firstSeason === null && season !== undefined)
    throw new NflError("INVALID_IMPORT", 400);
  if (
    options.summaryLevel !== undefined &&
    !["player_stats", "team_stats"].includes(name)
  )
    throw new NflError("INVALID_IMPORT", 400);
  if (options.statType !== undefined && name !== "nextgen_stats")
    throw new NflError("INVALID_IMPORT", 400);
  let file: string = entry.file;
  if (name === "player_stats" || name === "team_stats") {
    const level = options.summaryLevel ?? "week";
    if (!["week", "reg", "post", "reg+post"].includes(level))
      throw new NflError("INVALID_IMPORT", 400);
    file += `_${level.replace("+", "")}_${season}`;
  } else if (name === "nextgen_stats") {
    const type = options.statType ?? "passing";
    if (!["passing", "rushing", "receiving"].includes(type))
      throw new NflError("INVALID_IMPORT", 400);
    file += `_${type}`;
  } else if (entry.firstSeason !== null && name !== "schedules")
    file += `_${season}`;
  // Unlike most releases, NGS publishes gzip CSV but no plain .csv asset.
  const extension =
    format === "csv" && name === "nextgen_stats" ? "csv.gz" : format;
  const url = `${NFLVERSE_BASE}${entry.tag}/${file}.${extension}`;
  // All SQL fragments originate in this finite catalog, never arbitrary URLs/identifiers.
  const reader =
    format === "parquet"
      ? `read_parquet('${url}')`
      : `read_csv('${url}', header=true, all_varchar=true, nullstr=['','NA','NULL'])`;
  const filter =
    season === undefined
      ? ""
      : ` WHERE TRY_CAST(season AS INTEGER) = ${season}`;
  return { name, url, season, format, sql: `SELECT * FROM ${reader}${filter}` };
}

export type NflRow = Record<string, unknown>;
export interface NflReader {
  query(sql: string): Promise<{ rows: NflRow[] }>;
}
/** Bulk loaders return raw upstream columns, not the curated NflDataset.
 * Explicit seasons only; caller owns the server-side SQL connection. */
export async function loadNfl(
  client: NflReader,
  name: NflLoader,
  options: NflLoadOptions = {},
): Promise<NflRow[]> {
  const plan = nflLoadPlan(name, options);
  const limit = name === "players" ? 50000 : name === "pbp" ? 100000 : 50000;
  const { rows } = await client.query(`${plan.sql} LIMIT ${limit + 1}`);
  if (rows.length > limit) throw new NflError("INVALID_IMPORT");
  return rows;
}
export const loadPlayers = (client: NflReader) => loadNfl(client, "players");
export const loadRosters = (client: NflReader, season: number) =>
  loadNfl(client, "rosters", { season });
export const loadSchedules = (client: NflReader, season: number) =>
  loadNfl(client, "schedules", { season });
export const loadTeams = (client: NflReader) => loadNfl(client, "teams");
export const loadPlayerStats = (
  client: NflReader,
  season: number,
  summaryLevel: NflLoadOptions["summaryLevel"] = "week",
) => loadNfl(client, "player_stats", { season, summaryLevel });

/** Return only fixed messages; never driver errors, SQL or credentials. */
export function nflErrorResponse(error: unknown): Response {
  const safe =
    error instanceof NflError ? error : new NflError("BACKEND_UNAVAILABLE");
  return Response.json(
    { code: safe.code, message: safe.message },
    {
      status: safe.status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
