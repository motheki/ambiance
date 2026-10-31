import type { NflPlayer } from "./nfl-types";

export const NFL_SEARCH_MAX_ROWS = 4000;
export const NFL_SEARCH_MAX_LIMIT = 50;
export const NFL_SEARCH_MAX_QUERY = 256;
export const NFL_SEARCH_MAX_TOKENS = 12;
export const NFL_SEARCH_ERROR =
  "DuckDB local search is unavailable. Using JavaScript fallback.";

export type NflSearchSort =
  "rating" | "passingYards" | "rushingYards" | "receivingYards" | "name";
export interface NflSearchOptions {
  query: string;
  position: string;
  team: string;
  sort: NflSearchSort;
  limit: number;
  offset: number;
}
export interface NflSearchResult {
  players: NflPlayer[];
  total: number;
}
export interface NflSearchState extends NflSearchResult {
  loading: boolean;
  engine: "loading" | "duckdb-wasm" | "fallback";
  error: string | null;
}

// Normalize both the indexed data AND input in JS. SQL never relies on a
// different ICU/unaccent implementation. Marks, case and whitespace are shared.
export function normalizeNflText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
}

const ORDER_COLUMNS = {
  rating: "rating",
  passingYards: "passing_yards",
  rushingYards: "rushing_yards",
  receivingYards: "receiving_yards",
  name: "name_key",
} as const;

function boundedInteger(
  value: number,
  fallback: number,
  min: number,
  max: number,
) {
  return Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.trunc(value)))
    : fallback;
}

export function normalizeNflSearch(options: NflSearchOptions) {
  const text = normalizeNflText(options.query.slice(0, NFL_SEARCH_MAX_QUERY));
  return {
    tokens: text ? text.split(" ").slice(0, NFL_SEARCH_MAX_TOKENS) : [],
    position: normalizeNflText(options.position.slice(0, NFL_SEARCH_MAX_QUERY)),
    team: normalizeNflText(options.team.slice(0, NFL_SEARCH_MAX_QUERY)),
    sort: Object.hasOwn(ORDER_COLUMNS, options.sort) ? options.sort : "rating",
    limit: boundedInteger(
      options.limit,
      NFL_SEARCH_MAX_LIMIT,
      1,
      NFL_SEARCH_MAX_LIMIT,
    ),
    offset: boundedInteger(options.offset, 0, 0, NFL_SEARCH_MAX_ROWS),
  };
}

export interface NflSearchRow {
  row_id: number;
  id_key: string;
  name_key: string;
  search_text: string;
  position_key: string;
  team_key: string;
  rating: number | null;
  passing_yards: number | null;
  rushing_yards: number | null;
  receiving_yards: number | null;
}
const finite = (value: number | null) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** Never send the full player (or any account data) to the worker. */
export function nflSearchRows(players: readonly NflPlayer[]): NflSearchRow[] {
  return players.slice(0, NFL_SEARCH_MAX_ROWS).map((player, row_id) => ({
    row_id,
    id_key: player.id,
    name_key: normalizeNflText(player.name),
    search_text: normalizeNflText(
      `${player.name} ${player.team ?? ""} ${player.position}`,
    ),
    position_key: normalizeNflText(player.position),
    team_key: normalizeNflText(player.team),
    rating: finite(player.rating),
    passing_yards: finite(player.passingYards),
    rushing_yards: finite(player.rushingYards),
    receiving_yards: finite(player.receivingYards),
  }));
}

/** DuckDB's default binary UTF-8 ordering, not localeCompare/UTF-16 ordering. */
function compareText(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const difference = left[i].codePointAt(0)! - right[i].codePointAt(0)!;
    if (difference) return difference;
  }
  return left.length - right.length;
}

export function searchNflFallback(
  players: readonly NflPlayer[],
  options: NflSearchOptions,
  rows = nflSearchRows(players),
): NflSearchResult {
  const input = normalizeNflSearch(options);
  const column = ORDER_COLUMNS[input.sort];
  const matched = rows.filter(
    (row) =>
      (input.position === "all" || row.position_key === input.position) &&
      (input.team === "all" || row.team_key === input.team) &&
      input.tokens.every((token) => row.search_text.includes(token)),
  );
  matched.sort((a, b) => {
    const left = a[column];
    const right = b[column];
    const primary =
      left === null
        ? right === null
          ? 0
          : 1
        : right === null
          ? -1
          : typeof left === "string" && typeof right === "string"
            ? compareText(left, right)
            : Number(right) - Number(left);
    return (
      primary ||
      compareText(a.name_key, b.name_key) ||
      compareText(a.id_key, b.id_key) ||
      a.row_id - b.row_id
    );
  });
  return {
    players: matched
      .slice(input.offset, input.offset + input.limit)
      .map((row) => players[row.row_id]),
    total: matched.length,
  };
}

/** Only static SELECT statements and allowlisted identifiers. Values are bound,
 * including pagination. contains(), not LIKE, makes %, _, quotes literal. */
export function nflSearchSql(options: NflSearchOptions) {
  const input = normalizeNflSearch(options);
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (input.position !== "all") {
    clauses.push("position_key = ?");
    params.push(input.position);
  }
  if (input.team !== "all") {
    clauses.push("team_key = ?");
    params.push(input.team);
  }
  for (const token of input.tokens) {
    clauses.push("contains(search_text, ?)");
    params.push(token);
  }
  const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
  const direction = input.sort === "name" ? "ASC" : "DESC";
  return {
    countSql: `SELECT CAST(count(*) AS INTEGER) AS total FROM nfl_players${where}`,
    pageSql: `SELECT row_id FROM nfl_players${where} ORDER BY ${ORDER_COLUMNS[input.sort]} ${direction} NULLS LAST, name_key ASC NULLS LAST, id_key ASC, row_id ASC LIMIT ? OFFSET ?`,
    countParams: params,
    pageParams: [...params, input.limit, input.offset],
  };
}

/** Request lifetime is separate from the worker lifetime. Cleanup suppresses
 * stale successes AND failures without disposing a reusable source session. */
export function startNflSearchRequest(
  players: NflPlayer[],
  options: NflSearchOptions,
  ready: Promise<{
    search(options: NflSearchOptions): Promise<NflSearchResult>;
  }>,
  publish: (state: NflSearchState) => void,
): () => void {
  let stale = false;
  void Promise.resolve().then(async () => {
    if (stale) return;
    publish({
      players: [],
      total: 0,
      loading: true,
      engine: "loading",
      error: null,
    });
    try {
      const session = await ready;
      if (stale) return;
      const result = await session.search(options);
      if (!stale)
        publish({
          ...result,
          loading: false,
          engine: "duckdb-wasm",
          error: null,
        });
    } catch {
      if (!stale)
        publish({
          ...searchNflFallback(players, options),
          loading: false,
          engine: "fallback",
          error: NFL_SEARCH_ERROR,
        });
    }
  });
  return () => {
    stale = true;
  };
}

/** A rejection cannot poison later tasks. Dispose prevents queued work starting. */
export function createNflQueryQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  let closed = false;
  return {
    run<T>(task: () => Promise<T>): Promise<T> {
      const result = tail.then(() => {
        if (closed) throw new Error("NFL search session closed");
        return task();
      });
      tail = result.catch(() => undefined);
      return result;
    },
    close() {
      closed = true;
    },
  };
}
