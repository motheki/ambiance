import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { createConvexNflStore } from "./convex-store";
import { NflError, validateNflSeason } from "./nflread";
import { footballId, footballTeamId } from "./football/ids";
import { normalizePlayerSearch } from "./football/queries";
import { normalizeGamePlays } from "./football/plays";
import { isGamePlaysPage } from "./nfl-contracts";
import {
  CATALOG_TAG,
  CROSS_SEASON_TAG,
  FOOTBALL_TAG,
  footballCachePolicy,
  footballCacheTags,
  seasonTag,
} from "./football/cache-policy";
import { missingAs, requireFootballResult } from "./football/cache-result";
import type { GamePlaysInput, PlayerSearchInput, PlayerSearchResult } from "./nfl-types";
import { spiderGroup, type SpiderGroup, type SpiderPeers } from "./football/spider";
export type {
  Coverage,
  FootballMetric,
  GameProfile,
  GamePlaysPage,
  NflDataset,
  NflDirectory,
  NflGame,
  NflPlayer,
  NflSource,
  NflTeam,
  PlayerProfile,
  PlayerSearchInput,
  PlayerSearchResult,
  TeamProfile,
} from "./nfl-types";
const store = createConvexNflStore();
const seasonArg = async (season?: number) =>
  season === undefined
    ? undefined
    : validateNflSeason(season, Number((await getFootballToday()).slice(0, 4)));

// Normalize and validate BEFORE cache scopes; throw for missing results inside them.
async function dataset(season?: number) {
  "use cache";
  cacheLife(footballCachePolicy(season));
  cacheTag(...footballCacheTags(season));
  const result = requireFootballResult(await store.getDataset(season));
  cacheTag(seasonTag(result.season));
  return result;
}
const requestDataset = cache(dataset);
export async function getNflDataset(season?: number) {
  return missingAs(requestDataset(await seasonArg(season)), null);
}
async function sources() {
  "use cache";
  cacheLife(footballCachePolicy());
  cacheTag(FOOTBALL_TAG, CATALOG_TAG);
  const result = await store.getDataSources();
  return requireFootballResult(result.sources.length ? result : null);
}
export async function getDataSources() {
  return missingAs(sources(), { sources: [], updatedAt: null });
}
async function directory(season: number | undefined, kind: "teams" | "games") {
  "use cache";
  cacheLife(footballCachePolicy(season));
  cacheTag(...footballCacheTags(season));
  const result = requireFootballResult(await store.getDirectory(season, kind));
  cacheTag(seasonTag(result.season));
  return result;
}
const requestDirectory = cache(directory);
export async function getNflDirectory(season?: number, kind: "teams" | "games" = "games") {
  if (kind !== "teams" && kind !== "games") throw new NflError("INVALID_REQUEST", 400);
  return missingAs(requestDirectory(await seasonArg(season), kind), null);
}
async function seasons() {
  "use cache";
  cacheLife(footballCachePolicy());
  cacheTag(FOOTBALL_TAG, CATALOG_TAG);
  const result = await store.getAvailableSeasons();
  return requireFootballResult(result.length ? result : null);
}
export async function getAvailableSeasons() {
  return missingAs(seasons(), []);
}
async function player(id: string, season?: number) {
  "use cache";
  cacheTag(...footballCacheTags(season), CROSS_SEASON_TAG);
  const result = requireFootballResult(await store.getPlayerProfile(id, season));
  cacheLife(footballCachePolicy(season === undefined ? undefined : result.player.season));
  cacheTag(seasonTag(result.player.season));
  return result;
}
const requestPlayer = cache(player);
export async function getPlayerProfile(id: string, season?: number) {
  return missingAs(requestPlayer(footballId(id), await seasonArg(season)), null);
}
async function positionPeers(season: number, group: SpiderGroup) {
  "use cache";
  cacheLife(footballCachePolicy(season));
  cacheTag(...footballCacheTags(season));
  return requireFootballResult((await store.getPositionPeers(season, group)) as SpiderPeers | null);
}
const requestPositionPeers = cache(positionPeers);
/** Peer distributions behind a player's percentile profile; null when the
 * position has no ranked group or the season has no published statistics. */
export async function getPositionPeers(season: number, position: string) {
  const group = spiderGroup(position);
  if (!group) return null;
  // The clock is read through the cached date so prerendering stays stable.
  return missingAs(requestPositionPeers((await seasonArg(season))!, group), null);
}
async function team(id: string, season?: number) {
  "use cache";
  cacheTag(...footballCacheTags(season), CROSS_SEASON_TAG);
  const result = requireFootballResult(await store.getTeamProfile(id, season));
  cacheLife(footballCachePolicy(season === undefined ? undefined : result.season));
  cacheTag(seasonTag(result.season));
  return result;
}
const requestTeam = cache(team);
export async function getTeamProfile(id: string, season?: number) {
  return missingAs(requestTeam(footballTeamId(id), await seasonArg(season)), null);
}
async function game(id: string) {
  "use cache";
  const result = requireFootballResult(await store.getGameProfile(id));
  cacheLife(footballCachePolicy(result.game.season));
  cacheTag(...footballCacheTags(result.game.season));
  return result;
}
const requestGame = cache(game);
export async function getGameProfile(id: string) {
  return missingAs(requestGame(footballId(id)), null);
}
/** Cursor pages are snapshot-bound, on-demand reads, never persistent cache entries. */
export async function getGamePlays(input: GamePlaysInput) {
  const result = await store.getGamePlays(normalizeGamePlays(input));
  if (!isGamePlaysPage(result)) throw new NflError("INVALID_PLAY_RESPONSE");
  return result;
}
async function search(input: PlayerSearchInput) {
  "use cache";
  cacheLife(footballCachePolicy(input.season));
  cacheTag(...footballCacheTags(input.season));
  if (input.season === undefined) cacheTag(CROSS_SEASON_TAG);
  const result = await store.searchPlayers(input);
  return requireFootballResult(result.total > 0 ? result : null);
}
const requestSearch = cache(search);
export async function searchPlayers(input: PlayerSearchInput): Promise<PlayerSearchResult> {
  const n = normalizePlayerSearch(input, Number((await getFootballToday()).slice(0, 4)));
  return missingAs(
    requestSearch({
      query: n.query,
      season: n.season,
      team: n.team ?? undefined,
      position: n.position ?? undefined,
      limit: n.limit,
      offset: n.offset,
    }),
    { players: [], total: 0, hasMore: false },
  );
}

export type NflLeadersInput = {
  season?: number;
  seasonType?: "REG" | "POST";
  /** Question-metric keys; default the headline set. */
  keys?: string[];
  /** Rows per category, 1–25 (default 10). */
  limit?: number;
};
async function leaders(input: NflLeadersInput) {
  "use cache";
  cacheTag(...footballCacheTags(input.season));
  const result = requireFootballResult(await store.getLeaders(input));
  cacheLife(footballCachePolicy(input.season === undefined ? undefined : result.season));
  cacheTag(seasonTag(result.season));
  return result;
}
const requestLeaders = cache(leaders);
/** Season leaderboards (qualified minimums for rates); null without the season. */
export async function getNflLeaders(input: NflLeadersInput = {}) {
  const { seasonType, keys, limit } = input;
  if (
    (seasonType !== undefined && seasonType !== "REG" && seasonType !== "POST") ||
    (keys !== undefined &&
      (!Array.isArray(keys) ||
        keys.length > 40 ||
        keys.some((key) => typeof key !== "string" || !/^[A-Za-z]{1,40}$/.test(key)))) ||
    (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 25))
  )
    throw new NflError("INVALID_REQUEST", 400);
  const season = await seasonArg(input.season);
  return missingAs(
    requestLeaders(
      Object.fromEntries(
        Object.entries({ season, seasonType, keys, limit }).filter(([, v]) => v !== undefined),
      ) as NflLeadersInput,
    ),
    null,
  );
}

async function snapshot() {
  "use cache";
  cacheLife(footballCachePolicy());
  cacheTag(...footballCacheTags());
  const result = requireFootballResult(await store.getSnapshot());
  cacheTag(seasonTag(result.season));
  return result;
}
/** Home-hub glance: latest week's results and top three of headline stats. */
export async function getNflSnapshot() {
  return missingAs(snapshot(), null);
}

// A short-lived UTC date keeps schedule labels fresh without blocking prefetches.
export async function getFootballToday() {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  return new Date().toISOString().slice(0, 10);
}
