/** Frontend half of the shared typeahead contract (GET /api/search/suggest). */
export type SuggestLeague = "all" | "nfl" | "college";
export type Suggestion = {
  league: "nfl" | "college";
  kind: "player" | "team";
  id: string;
  name: string;
  detail: string;
  image: string | null;
  href: string;
};
export type SuggestResponse = { query: string; suggestions: Suggestion[] };

export const SUGGEST_MIN_LENGTH = 2;
export const SUGGEST_LIMIT = 8;
export const SUGGEST_DEBOUNCE_MS = 150;

export function suggestUrl(query: string, league: SuggestLeague, limit = SUGGEST_LIMIT): string {
  const params = new URLSearchParams({
    q: query.trim().slice(0, 64),
    league,
    limit: String(Math.max(1, Math.min(12, Math.trunc(limit)))),
  });
  return `/api/search/suggest?${params}`;
}

const text = (value: unknown, max = 200): value is string =>
  typeof value === "string" && value.length <= max;

/** Only same-origin paths into a league section are followed. */
function internalHref(value: unknown): value is string {
  return text(value, 300) && /^\/(?:nfl|college)\/[\w\-/.%]+(?:\?[\w=&%.-]*)?$/.test(value);
}

export function isSuggestion(value: unknown): value is Suggestion {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  return (
    (s.league === "nfl" || s.league === "college") &&
    (s.kind === "player" || s.kind === "team") &&
    text(s.id, 64) &&
    text(s.name) &&
    text(s.detail) &&
    (s.image === null || text(s.image, 500)) &&
    internalHref(s.href)
  );
}

/**
 * Never throws: a missing endpoint, an error status, malformed JSON or a
 * network failure all read as "no suggestions". Aborts propagate so stale
 * requests are discarded by the caller.
 */
export async function fetchSuggestions(
  query: string,
  league: SuggestLeague,
  { signal, limit }: { signal?: AbortSignal; limit?: number } = {},
): Promise<Suggestion[]> {
  if (query.trim().length < SUGGEST_MIN_LENGTH) return [];
  let response: Response;
  try {
    response = await fetch(suggestUrl(query, league, limit), {
      signal,
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return [];
  }
  if (!response.ok) return [];
  try {
    const data = (await response.json()) as Partial<SuggestResponse>;
    return Array.isArray(data.suggestions) ? data.suggestions.filter(isSuggestion) : [];
  } catch (error) {
    if (signal?.aborted) throw error;
    return [];
  }
}

/** Where Enter goes when no suggestion is highlighted: the league's full search. */
/** Where Enter goes with no suggestion chosen: the league's player search, or
 * the cross-league results page for the All scope. */
export function searchPageHref(query: string, league: SuggestLeague): string {
  const params = new URLSearchParams({ q: query.trim().slice(0, 64) });
  const path =
    league === "college" ? "/college/players" : league === "nfl" ? "/nfl/players" : "/search";
  return `${path}?${params}`;
}
