import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { createConvexNflStore } from "./convex-store";
import { validateNflSeason } from "./nflread";
import { footballTeamId } from "./football/ids";
import type { NflTeam } from "./nfl-types";

const store = createConvexNflStore();

async function teams(season: number): Promise<NflTeam[]> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 900 });
  cacheTag("football");
  return store.getTeams(season);
}
const requestTeams = cache(teams);

export async function getNflTeams(season: number) {
  return requestTeams(validateNflSeason(season));
}

async function team(id: string, season: number) {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 900 });
  cacheTag("football");
  return store.getTeam(id, season);
}
const requestTeam = cache(team);
export async function getNflTeam(id: string, season: number) {
  return requestTeam(footballTeamId(id), validateNflSeason(season));
}
