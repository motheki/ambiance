import { NflError, validateNflSeason } from "../nflread";
import type { PlayerSearchInput } from "../nfl-types";
import { ANALYTICS } from "./sql";
import { footballTeamId } from "./ids";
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
  const team = input.team === undefined ? null : footballTeamId(input.team);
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
    team,
    position: input.position ?? null,
    limit,
    offset,
  };
}
export function playerSearchPlan(
  input: ReturnType<typeof normalizePlayerSearch>,
  season: number,
) {
  const compactName = "regexp_replace(name_key,'[^a-z0-9]','','g')";
  const compactQuery = "regexp_replace($2::VARCHAR,'[^a-z0-9]','','g')";
  const filter = `season=$1 AND ($2::VARCHAR='' OR contains(name_key,$2) OR (${compactQuery}<>'' AND contains(${compactName},${compactQuery}))) AND ($3::VARCHAR IS NULL OR team_id=$3) AND ($4::VARCHAR IS NULL OR position=$4)`;
  const params = [season, input.query, input.team, input.position];
  return {
    countSql: `SELECT count(*) AS total FROM ${ANALYTICS}.players WHERE ${filter}`,
    countParams: params,
    // Exact/prefix name matches first; active production ahead of roster-only rows.
    // Stable ID ties preserve pagination. Missing production is never stored as zero.
    pageSql: `SELECT payload FROM ${ANALYTICS}.players WHERE ${filter}
      ORDER BY CASE WHEN $2::VARCHAR<>'' AND ${compactName}=${compactQuery} THEN 0
        WHEN $2::VARCHAR<>'' AND starts_with(${compactName},${compactQuery}) THEN 1 ELSE 2 END,
      CASE WHEN try_cast(payload->>'games' AS DOUBLE)>0 THEN 0 ELSE 1 END,
      greatest(coalesce(try_cast(payload->>'passingYards' AS DOUBLE),0)/25,
        coalesce(try_cast(payload->>'rushingYards' AS DOUBLE),0)/10,
        coalesce(try_cast(payload->>'receivingYards' AS DOUBLE),0)/10) DESC,
      try_cast(payload->>'games' AS DOUBLE) DESC NULLS LAST,name_key,id LIMIT $5 OFFSET $6`,
    pageParams: [...params, input.limit, input.offset],
  };
}
