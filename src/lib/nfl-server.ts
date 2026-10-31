import "server-only";
import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { createNflStore } from "./nfl-store";
import { validateNflSeason } from "./nflread";
import { footballId } from "./football/ids";
import { normalizePlayerSearch } from "./football/queries";
import { createFootballImporter, type ImportOptions } from "./football/ingest";
import type { PlayerSearchInput } from "./nfl-types";
export type {
  Coverage,
  FootballMetric,
  GameProfile,
  NflDataset,
  NflGame,
  NflPlayer,
  NflSource,
  NflTeam,
  PlayerProfile,
  PlayerSearchInput,
  PlayerSearchResult,
  TeamProfile,
} from "./nfl-types";
const store = createNflStore();
const seasonArg = (season?: number) =>
  season === undefined ? undefined : validateNflSeason(season);
// Validate BEFORE entering a cache scope, so malformed arguments never form cache keys.
async function dataset(season?: number) {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 900 });
  cacheTag("football");
  return store.getDataset(season);
}
export async function getNflDataset(season?: number) {
  return dataset(seasonArg(season));
}
export async function getAvailableSeasons() {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 900 });
  cacheTag("football");
  return store.getAvailableSeasons();
}
async function player(id: string, season?: number) {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 900 });
  cacheTag("football");
  return store.getPlayerProfile(id, season);
}
export async function getPlayerProfile(id: string, season?: number) {
  return player(footballId(id), seasonArg(season));
}
async function team(id: string, season?: number) {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 900 });
  cacheTag("football");
  return store.getTeamProfile(id, season);
}
export async function getTeamProfile(id: string, season?: number) {
  return team(footballId(id), seasonArg(season));
}
async function game(id: string) {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 900 });
  cacheTag("football");
  return store.getGameProfile(id);
}
export async function getGameProfile(id: string) {
  return game(footballId(id));
}
async function search(input: PlayerSearchInput) {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 300 });
  cacheTag("football");
  return store.searchPlayers(input);
}
export async function searchPlayers(input: PlayerSearchInput) {
  const n = normalizePlayerSearch(input);
  return search({
    query: n.query,
    season: n.season,
    team: n.team ?? undefined,
    position: n.position ?? undefined,
    limit: n.limit,
    offset: n.offset,
  });
}
/** Called ONLY after explicit operator enablement in the cron route. */
export async function importNflData(options: ImportOptions) {
  try {
    return await createFootballImporter()(options);
  } finally {
    revalidateTag("football", { expire: 0 });
  }
}
