"use client";
import { useEffect, useRef, useState } from "react";
import type { PlayerSearchInput, PlayerSearchResult } from "@/lib/nfl-types";
import { PAGE_SIZE } from "@/components/nfl-ui";
import { isPlayerSearchResult } from "@/lib/nfl-contracts";
export function searchUrl(input: PlayerSearchInput): string {
  const params = new URLSearchParams({
    query: input.query.trim().slice(0, 100),
    limit: String(PAGE_SIZE),
    offset: String(Math.max(0, Math.min(4000, input.offset ?? 0))),
  });
  if (input.season !== undefined) params.set("season", String(input.season));
  if (input.position) params.set("position", input.position);
  if (input.team) params.set("team", input.team);
  return `/api/nfl/players?${params}`;
}
export function useNflSearch(
  input: PlayerSearchInput,
  initial: PlayerSearchResult,
) {
  const url = searchUrl(input);
  const [state, setState] = useState({ url, result: initial, error: false });
  const [retry, setRetry] = useState(0);
  const initialUrl = useRef(url);
  const hasSearched = useRef(false);
  useEffect(() => {
    // The Server Component already supplied this exact result.
    if (!hasSearched.current && url === initialUrl.current && retry === 0)
      return;
    hasSearched.current = true;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(15_000),
          ]),
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error("Search unavailable");
        const result: unknown = await response.json();
        if (!isPlayerSearchResult(result)) throw new Error("Invalid response");
        if (!controller.signal.aborted) setState({ url, result, error: false });
      } catch {
        if (!controller.signal.aborted)
          setState({
            url,
            result: { players: [], total: 0, hasMore: false },
            error: true,
          });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, retry]);
  return {
    result: state.url === url ? state.result : null,
    loading: state.url !== url,
    error: state.url === url && state.error,
    retry: () => setRetry((v) => v + 1),
  };
}
