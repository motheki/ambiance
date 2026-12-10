import "server-only";
import { getFootballToday } from "./nfl-server";
import { cache } from "react";
import { createConvexNflStore } from "./convex-store";
import { validateNflSeason } from "./nflread";
import { footballTeamId } from "./football/ids";
import { footballCacheEntry } from "./football/cache-policy";
import { missingAs, requireFootballResult } from "./football/cache-result";
import { cached } from "./football/data-cache";

const store = createConvexNflStore();
const teams = cached("nfl:teams", footballCacheEntry, async (season: number) => {
  const result = await store.getTeams(season);
  return requireFootballResult(result.length ? result : null);
});
const requestTeams = cache(teams);
export async function getNflTeams(season: number) {
  return missingAs(
    requestTeams(validateNflSeason(season, Number((await getFootballToday()).slice(0, 4)))),
    [],
  );
}
const team = cached(
  "nfl:team-row",
  (_id: string, season: number) => footballCacheEntry(season),
  async (id: string, season: number) => requireFootballResult(await store.getTeam(id, season)),
);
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
