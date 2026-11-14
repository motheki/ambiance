import { NflError, validateNflSeason } from "../nflread";
import type { PlayerSearchInput } from "../nfl-types";
import { footballTeamId } from "./ids";
export function normalizePlayerSearch(input: PlayerSearchInput, currentYear?: number) {
  if (
    !input ||
    typeof input.query !== "string" ||
    input.query.length > 128 ||
    Object.keys(input).some(
      (k) => !["query", "season", "team", "position", "limit", "offset"].includes(k),
    )
  )
    throw new NflError("INVALID_SEARCH", 400);
  if (input.season !== undefined) validateNflSeason(input.season, currentYear);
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
