"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { NflPlayer } from "../lib/nfl-types";
import {
  startNflSearchRequest,
  type NflSearchOptions,
  type NflSearchState,
} from "../lib/nfl-search";
import type { NflWasmSession } from "../lib/nfl-wasm";

const EMPTY: NflSearchState = {
  players: [],
  total: 0,
  loading: true,
  engine: "loading",
  error: null,
};

/** One worker per mounted source, not per keystroke. React Activity hides run
 * effect cleanup just like unmount; StrictMode replay creates a fresh lifetime.
 * No fallback scan/sort or DuckDB import occurs during SSR/initial render. */
export function useNflSearch(
  players: NflPlayer[],
  options: NflSearchOptions,
): NflSearchState {
  const { query, position, team, sort, limit, offset } = options;
  const request = useMemo(
    () => ({ query, position, team, sort, limit, offset }),
    [query, position, team, sort, limit, offset],
  );
  const owner = useRef<{
    source: NflPlayer[];
    ready: Promise<NflWasmSession>;
  } | null>(null);
  const [state, setState] = useState<{
    source: NflPlayer[];
    request: NflSearchOptions;
    result: NflSearchState;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let session: NflWasmSession | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const loading = import("../lib/nfl-wasm").then(async (module) => {
      if (controller.signal.aborted)
        throw new Error("Search initialization cancelled");
      const value = await module.createNflWasmSession(players, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        await value.dispose();
        throw new Error("Search initialization cancelled");
      }
      session = value;
      return value;
    });
    const ready = Promise.race([
      loading,
      new Promise<never>((_, reject) => {
        // Includes downloading the dynamic JS chunk, not just WASM startup.
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("Search initialization timed out"));
        }, 20_000);
      }),
    ]).finally(() => clearTimeout(timer));
    // Observe rejection even if React cleans up before the query effect runs.
    void ready.catch(() => undefined);
    const current = { source: players, ready };
    owner.current = current;
    return () => {
      clearTimeout(timer);
      controller.abort();
      void session?.dispose();
      if (owner.current === current) owner.current = null;
    };
  }, [players]);

  useEffect(() => {
    const current = owner.current;
    if (!current || current.source !== players) return;
    return startNflSearchRequest(players, request, current.ready, (result) => {
      setState({ source: players, request, result });
    });
  }, [players, request]);

  // Never display results from an older source/filter even before effects run.
  return state?.source === players && state.request === request
    ? state.result
    : EMPTY;
}
