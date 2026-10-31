import { NflError, validateNflSeason } from "../nflread";
import type { PlayerSearchInput } from "../nfl-types";
import { ANALYTICS } from "./sql";
export function normalizePlayerSearch(input: PlayerSearchInput) {
  if (
    !input ||
    typeof input.query !== "string" ||
    input.query.length > 128 ||
    Object.keys(input).some(
      (k) =>
        !["query", "season", "team", "position", "limit", "offset"].includes(k),
    )
  )
    throw new NflError("INVALID_SEARCH", 400);
  if (input.season !== undefined) validateNflSeason(input.season);
  const limit = input.limit ?? 25,
    offset = input.offset ?? 0;
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 4000
  )
    throw new NflError("INVALID_SEARCH", 400);
  if (input.team !== undefined && !/^\d{1,12}$/.test(input.team))
    throw new NflError("INVALID_SEARCH", 400);
  if (input.position !== undefined && !/^[A-Z]{1,5}$/.test(input.position))
    throw new NflError("INVALID_SEARCH", 400);
  return {
    query: input.query
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim(),
    season: input.season,
    team: input.team ?? null,
    position: input.position ?? null,
    limit,
    offset,
  };
}
export function playerSearchPlan(
  input: ReturnType<typeof normalizePlayerSearch>,
  season: number,
) {
  const filter = `season=$1 AND ($2::VARCHAR='' OR contains(name_key,$2)) AND ($3::VARCHAR IS NULL OR team_id=$3) AND ($4::VARCHAR IS NULL OR position=$4)`;
  const params = [season, input.query, input.team, input.position];
  return {
    countSql: `SELECT count(*) AS total FROM ${ANALYTICS}.players WHERE ${filter}`,
    countParams: params,
    pageSql: `SELECT payload FROM ${ANALYTICS}.players WHERE ${filter} ORDER BY name_key,id LIMIT $5 OFFSET $6`,
    pageParams: [...params, input.limit, input.offset],
  };
}
