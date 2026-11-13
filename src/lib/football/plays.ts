import type { GamePlaysInput } from "../nfl-types";
import { NflError } from "../nflread";
import { footballId } from "./ids";

export const PLAY_PAGE_SIZE = 50;
/** Opaque base64 token: signature, game binding and snapshot freshness are checked by Convex. */
export function isPlayCursor(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 1000 &&
    value.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value)
  );
}
export function normalizeGamePlays(input: GamePlaysInput) {
  const id = footballId(input.id);
  const limit = input.limit ?? PLAY_PAGE_SIZE;
  if (!Number.isInteger(limit) || limit < 1 || limit > PLAY_PAGE_SIZE)
    throw new NflError("INVALID_PLAY_LIMIT", 400);
  if (input.cursor !== undefined && !isPlayCursor(input.cursor))
    throw new NflError("INVALID_OR_STALE_PLAY_CURSOR", 400);
  return {
    id,
    limit,
    ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
  };
}
export function parseGamePlays(id: string, params: URLSearchParams) {
  if (
    [...params.keys()].some(
      (key) =>
        !["cursor", "limit"].includes(key) || params.getAll(key).length !== 1,
    )
  )
    throw new NflError("INVALID_REQUEST", 400);
  const limit = params.get("limit");
  if (limit !== null && !/^\d{1,2}$/.test(limit))
    throw new NflError("INVALID_PLAY_LIMIT", 400);
  return normalizeGamePlays({
    id,
    cursor: params.get("cursor") ?? undefined,
    limit: limit === null ? undefined : Number(limit),
  });
}
