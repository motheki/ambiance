import { isGamePlaysPage } from "@/lib/nfl-contracts";
import { PLAY_PAGE_SIZE } from "@/lib/football/plays";
import type { GamePlaysPage } from "@/lib/nfl-types";

export class GamePlayLoadError extends Error {
  constructor(public readonly stale = false) {
    super(
      stale
        ? "Game data changed. Play-by-play could not be reloaded. Please try again."
        : "More plays could not be loaded. Please try again.",
    );
  }
}
export async function loadGamePlays(
  id: string,
  cursor: string | null,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<{ page: GamePlaysPage; restarted: boolean }> {
  async function read(token: string | null): Promise<Response> {
    const params = new URLSearchParams({ limit: String(PLAY_PAGE_SIZE) });
    if (token !== null) params.set("cursor", token);
    return fetcher(`/api/nfl/games/${encodeURIComponent(id)}/plays?${params}`, {
      cache: "no-store",
      signal,
      headers: { Accept: "application/json" },
    });
  }
  let restarted = false;
  try {
    let response = await read(cursor);
    if (response.status === 400 && cursor !== null) {
      const error: unknown = await response.json();
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "INVALID_OR_STALE_PLAY_CURSOR"
      ) {
        restarted = true;
        response = await read(null);
      }
    }
    if (!response.ok) throw new GamePlayLoadError(restarted);
    const page: unknown = await response.json();
    if (
      !isGamePlaysPage(page) ||
      (cursor !== null && !restarted && page.nextCursor === cursor)
    )
      throw new GamePlayLoadError(restarted);
    return { page, restarted };
  } catch {
    throw new GamePlayLoadError(restarted);
  }
}
export function mergeGamePlays(
  previous: GamePlaysPage["plays"],
  page: GamePlaysPage,
  restarted: boolean,
) {
  if (restarted || !page.available) return page.plays;
  const ids = new Set(previous.map((play) => play.id));
  return [...previous, ...page.plays.filter((play) => !ids.has(play.id))];
}
