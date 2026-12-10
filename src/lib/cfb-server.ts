/** Next.js server adapter for college football. All reads live in Convex. */
import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { ConvexHttpClient } from "convex/browser";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import { NflError } from "./nflread";
import { CURRENT_CACHE, HISTORICAL_CACHE } from "./football/cache-policy";
import { missingAs, requireFootballResult } from "./football/cache-result";
import { currentCfbSeason, isCfbSeason } from "./cfb/season";
import { CFB_GROUPS } from "./cfb/metrics";
import { getFootballToday } from "./nfl-server";

export const CFB_TAG = "cfb";
const LATEST_TAG = "cfb:latest";
const seasonTag = (season: number) => `cfb:season:${season}`;
/** Completed seasons change rarely; the season in progress refreshes in minutes. */
const policy = (season?: number) =>
  season !== undefined && season < currentCfbSeason() ? HISTORICAL_CACHE : CURRENT_CACHE;

let cached: { url: string; client: ConvexHttpClient } | undefined;
async function read<Q extends FunctionReference<"query", "public">>(
  reference: Q,
  args: FunctionArgs<Q>,
): Promise<FunctionReturnType<Q>> {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new NflError("NOT_CONFIGURED");
  if (!cached || cached.url !== url) cached = { url, client: new ConvexHttpClient(url) };
  try {
    return await cached.client.query(reference, args);
  } catch {
    // Never forward Convex stack traces.
    console.error("[convex] College football query failed");
    throw new NflError("BACKEND_UNAVAILABLE");
  }
}
const seasonArg = (season?: number) => (season === undefined ? {} : { season });
// The clock is read through the cached UTC date so prerendering stays stable.
async function validSeason(season?: number) {
  if (season !== undefined && !isCfbSeason(season, new Date(await getFootballToday())))
    throw new NflError("INVALID_SEASON", 400);
  return season;
}
function validId(id: string) {
  if (!/^\d{1,12}$/.test(id)) throw new NflError("INVALID_ID", 400);
  return id;
}
function tag(requested: number | undefined, resolved: number) {
  cacheTag(
    CFB_TAG,
    requested === undefined ? LATEST_TAG : seasonTag(requested),
    seasonTag(resolved),
  );
}

// Validate BEFORE cache scopes; throw for missing results inside them so a
// missing season is never stored as a successful null entry.
async function seasons() {
  "use cache";
  cacheLife(CURRENT_CACHE);
  cacheTag(CFB_TAG, LATEST_TAG);
  const result = await read(api.cfb.seasons, {});
  return requireFootballResult(result.length ? result : null);
}
export async function getCfbSeasons() {
  return missingAs(seasons(), []);
}

async function overview(season?: number) {
  "use cache";
  const result = requireFootballResult(await read(api.cfb.overview, seasonArg(season)));
  cacheLife(policy(result.season));
  tag(season, result.season);
  return result;
}
const requestOverview = cache(overview);
export async function getCfbOverview(season?: number) {
  return missingAs(requestOverview(await validSeason(season)), null);
}

async function leaders(season?: number) {
  "use cache";
  const result = requireFootballResult(await read(api.cfb.leaders, seasonArg(season)));
  cacheLife(policy(result.season));
  tag(season, result.season);
  return result;
}
const requestLeaders = cache(leaders);
export async function getCfbLeaders(season?: number) {
  return missingAs(requestLeaders(await validSeason(season)), null);
}

async function team(id: string, season?: number) {
  "use cache";
  const result = requireFootballResult(await read(api.cfb.team, { id, ...seasonArg(season) }));
  cacheLife(policy(result.season));
  tag(season, result.season);
  return result;
}
const requestTeam = cache(team);
export async function getCfbTeam(id: string, season?: number) {
  return missingAs(requestTeam(validId(id), await validSeason(season)), null);
}

async function player(id: string, season?: number) {
  "use cache";
  const result = requireFootballResult(await read(api.cfb.player, { id, ...seasonArg(season) }));
  cacheLife(policy(result.season));
  tag(season, result.season);
  return result;
}
const requestPlayer = cache(player);
export async function getCfbPlayer(id: string, season?: number) {
  return missingAs(requestPlayer(validId(id), await validSeason(season)), null);
}

async function search(query: string, season?: number) {
  "use cache";
  const result = requireFootballResult(await read(api.cfb.search, { query, ...seasonArg(season) }));
  cacheLife(policy(result.season));
  tag(season, result.season);
  return result;
}
/** Case and surrounding whitespace do not change the result or the cache key. */
export function normalizeCfbQuery(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 64);
}
export async function searchCfb(query: string, season?: number) {
  return missingAs(search(normalizeCfbQuery(query), await validSeason(season)), null);
}

async function weeks(season?: number) {
  "use cache";
  const result = requireFootballResult(await read(api.cfb.weeks, seasonArg(season)));
  cacheLife(policy(result.season));
  tag(season, result.season);
  return result;
}
const requestWeeks = cache(weeks);
/** Scoreboard weeks of a season and the current one (latest with a result). */
export async function getCfbWeeks(season?: number) {
  return missingAs(requestWeeks(await validSeason(season)), null);
}

export type CfbScoreboardInput = {
  season?: number;
  seasonType?: "regular" | "postseason";
  week?: number;
  subdivision?: "fbs" | "fcs";
};
async function scoreboard(input: CfbScoreboardInput) {
  "use cache";
  const result = requireFootballResult(await read(api.cfb.scoreboard, input));
  cacheLife(policy(result.season));
  tag(input.season, result.season);
  return result;
}
const requestScoreboard = cache(scoreboard);
/** One week's games; without `week`, the current week (of `seasonType`). */
export async function getCfbScoreboard(input: CfbScoreboardInput = {}) {
  const { seasonType, week, subdivision } = input;
  if (
    (seasonType !== undefined && seasonType !== "regular" && seasonType !== "postseason") ||
    (week !== undefined && (!Number.isInteger(week) || week < 0 || week > 30)) ||
    (subdivision !== undefined && subdivision !== "fbs" && subdivision !== "fcs")
  )
    throw new NflError("INVALID_REQUEST", 400);
  const season = await validSeason(input.season);
  return missingAs(
    requestScoreboard(
      Object.fromEntries(
        Object.entries({ season, seasonType, week, subdivision }).filter(
          ([, v]) => v !== undefined,
        ),
      ) as CfbScoreboardInput,
    ),
    null,
  );
}

async function game(id: string) {
  "use cache";
  const result = requireFootballResult(await read(api.cfb.game, { id }));
  cacheLife(policy(result.season));
  cacheTag(CFB_TAG, seasonTag(result.season));
  return result;
}
const requestGame = cache(game);
/** A game with its box score; null when no published season has it. */
export async function getCfbGame(id: string) {
  return missingAs(requestGame(validId(id)), null);
}

async function playerGames(id: string, season: number) {
  "use cache";
  cacheLife(policy(season));
  cacheTag(CFB_TAG, seasonTag(season));
  return requireFootballResult(await read(api.cfb.playerGames, { id, season }));
}
const requestPlayerGames = cache(playerGames);
/** A player's line in each completed game of their team's season; null when
 * the season does not hold the player. */
export async function getCfbPlayerGames(id: string, season: number) {
  return missingAs(requestPlayerGames(validId(id), (await validSeason(season))!), null);
}

async function teams(season?: number) {
  "use cache";
  const result = requireFootballResult(await read(api.cfb.teams, seasonArg(season)));
  cacheLife(policy(result.season));
  tag(season, result.season);
  return result;
}
const requestTeams = cache(teams);
/** Division I teams by subdivision and conference, in standings order. */
export async function getCfbTeams(season?: number) {
  return missingAs(requestTeams(await validSeason(season)), null);
}

export type CfbPlayersInput = {
  season?: number;
  group?: string;
  teamId?: string;
  cursor?: string;
  limit?: number;
};
async function players(input: CfbPlayersInput) {
  "use cache";
  const result = requireFootballResult(await read(api.cfb.players, input));
  cacheLife(policy(result.season));
  tag(input.season, result.season);
  return result;
}
const requestPlayers = cache(players);
/** FBS players by production, highest first; page with `cursor`. */
export async function getCfbPlayers(input: CfbPlayersInput = {}) {
  const { group, teamId, cursor, limit } = input;
  if (
    (group !== undefined && !(CFB_GROUPS as readonly string[]).includes(group)) ||
    (cursor !== undefined && (cursor.length === 0 || cursor.length > 2048)) ||
    (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 50))
  )
    throw new NflError("INVALID_REQUEST", 400);
  const season = await validSeason(input.season);
  return missingAs(
    requestPlayers(
      Object.fromEntries(
        Object.entries({
          season,
          group,
          teamId: teamId === undefined ? undefined : validId(teamId),
          cursor,
          limit,
        }).filter(([, v]) => v !== undefined),
      ) as CfbPlayersInput,
    ),
    null,
  );
}

async function snapshot() {
  "use cache";
  cacheLife(CURRENT_CACHE);
  const result = requireFootballResult(await read(api.cfb.snapshot, {}));
  tag(undefined, result.season);
  return result;
}
/** Home-hub glance: latest week's FBS results, AP top five, top three leaders. */
export async function getCfbSnapshot() {
  return missingAs(snapshot(), null);
}

const RECRUITING_CACHE = { stale: 300, revalidate: 3600, expire: 86400 };
async function recruiting(year?: number) {
  "use cache";
  cacheLife(RECRUITING_CACHE);
  cacheTag(CFB_TAG, "cfb:recruiting");
  return requireFootballResult(
    await read(api.cfb.recruitingClass, year === undefined ? {} : { year }),
  );
}
const requestRecruiting = cache(recruiting);
/** One recruiting class (the latest stored without `year`); null when absent. */
export async function getCfbRecruiting(year?: number) {
  if (year !== undefined && (!Number.isInteger(year) || year < 2000 || year > 2100))
    throw new NflError("INVALID_REQUEST", 400);
  return missingAs(requestRecruiting(year), null);
}
