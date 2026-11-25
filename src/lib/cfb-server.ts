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
