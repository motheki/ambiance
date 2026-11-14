import "server-only";
import { getFootballToday } from "./nfl-server";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { createConvexNflStore } from "./convex-store";
import { validateNflSeason } from "./nflread";
import { footballTeamId } from "./football/ids";
import { footballCachePolicy, footballCacheTags } from "./football/cache-policy";
import { missingAs, requireFootballResult } from "./football/cache-result";

const store = createConvexNflStore();
async function teams(season: number) {
  "use cache";
  cacheLife(footballCachePolicy(season));
  cacheTag(...footballCacheTags(season));
  const result = await store.getTeams(season);
  return requireFootballResult(result.length ? result : null);
}
const requestTeams = cache(teams);
export async function getNflTeams(season: number) {
  return missingAs(
    requestTeams(validateNflSeason(season, Number((await getFootballToday()).slice(0, 4)))),
    [],
  );
}
async function team(id: string, season: number) {
  "use cache";
  cacheLife(footballCachePolicy(season));
  cacheTag(...footballCacheTags(season));
  return requireFootballResult(await store.getTeam(id, season));
}
const requestTeam = cache(team);
export async function getNflTeam(id: string, season: number) {
  return missingAs(
    requestTeam(
      footballTeamId(id),
      validateNflSeason(season, Number((await getFootballToday()).slice(0, 4))),
    ),
    null,
  );
}
