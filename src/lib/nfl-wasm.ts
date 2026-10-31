import type { NflPlayer } from "./nfl-types";
import type { NflLoadPlan, NflRow } from "./nflread";
import {
  createNflQueryQueue,
  NFL_SEARCH_MAX_ROWS,
  nflSearchRows,
  nflSearchSql,
  type NflSearchOptions,
  type NflSearchResult,
} from "./nfl-search";

// Must match scripts/prepare-duckdb.mjs. A dependency upgrade requires an explicit
// review of bundle names/API and changing both pins; never load a CDN fallback.
export const NFL_DUCKDB_VERSION = "1.33.1-dev110.0";
const ASSETS = `/duckdb/${NFL_DUCKDB_VERSION}`;
export const NFL_DUCKDB_ASSETS = {
  wasm: `${ASSETS}/duckdb-base.wasm`,
  worker: `${ASSETS}/duckdb-browser-base.worker.js`,
} as const;

export interface NflSqlTable {
  toArray(): Iterable<Record<string, unknown>>;
}
export interface NflSqlConnection {
  query(sql: string): Promise<NflSqlTable>;
  prepare(sql: string): Promise<{
    query(...params: (string | number | null)[]): Promise<NflSqlTable>;
    close(): Promise<void>;
  }>;
  close(): Promise<void>;
}
export interface NflWasmRuntime {
  connection: NflSqlConnection;
  dispose(): Promise<void>;
}
export interface NflWasmSession {
  search(options: NflSearchOptions): Promise<NflSearchResult>;
  dispose(): Promise<void>;
}

function abortError() {
  return new Error("NFL search session stopped or timed out");
}

/** Also handles workers that fail without rejecting their pending RPC promise. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => undefined);
    return Promise.reject(abortError());
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(abortError());
    signal.addEventListener("abort", abort, { once: true });
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

async function browserRuntime(signal: AbortSignal): Promise<NflWasmRuntime> {
  if (typeof window === "undefined" || typeof Worker === "undefined")
    throw new Error("Browser workers are unavailable");
  // Called only from the hook's effect; neither the module nor WASM initializes
  // during server rendering. Installed types use base/threads, NOT mvp/eh.
  const duckdb = await abortable(import("@duckdb/duckdb-wasm"), signal);
  const bundle = await abortable(
    duckdb.selectBundle({
      base: {
        mainModule: NFL_DUCKDB_ASSETS.wasm,
        mainWorker: NFL_DUCKDB_ASSETS.worker,
      },
    }),
    signal,
  );
  if (signal.aborted) throw abortError();
  const worker = new Worker(bundle.mainWorker!);
  let db: InstanceType<typeof duckdb.AsyncDuckDB>;
  try {
    db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  } catch (error) {
    worker.terminate();
    throw error;
  }
  let connection: NflSqlConnection | undefined;
  let disposed: Promise<void> | undefined;
  const dispose = () => {
    if (disposed) return disposed;
    disposed = (async () => {
      // Graceful disconnect when responsive; forced termination remains bounded
      // when initialization/query/close itself has stalled or the worker died.
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          connection?.close().catch(() => undefined),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 100);
          }),
        ]);
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        void db.terminate().catch(() => undefined);
        worker.terminate();
      }
    })();
    return disposed;
  };
  const onAbort = () => {
    void dispose();
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    // Absolute module URL is required when the worker lives in a nested path.
    await abortable(
      db.instantiate(new URL(bundle.mainModule, window.location.origin).href),
      signal,
    );
    await abortable(
      db.open({ path: ":memory:", maximumThreads: 1, spill: false }),
      signal,
    );
    const connecting = db.connect().then((value) => {
      if (signal.aborted) {
        void value.close().catch(() => undefined);
        throw abortError();
      }
      connection = value;
      return value;
    });
    await abortable(connecting, signal);
    return { connection: connection!, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}

const CREATE_TABLE = `CREATE TABLE nfl_players (
  row_id INTEGER PRIMARY KEY, id_key VARCHAR NOT NULL, name_key VARCHAR NOT NULL,
  search_text VARCHAR NOT NULL, position_key VARCHAR NOT NULL, team_key VARCHAR NOT NULL,
  rating DOUBLE, passing_yards DOUBLE, rushing_yards DOUBLE, receiving_yards DOUBLE
)`;

async function prepared(
  connection: NflSqlConnection,
  sql: string,
  params: (string | number | null)[],
) {
  const statement = await connection.prepare(sql);
  try {
    return await statement.query(...params);
  } finally {
    await statement.close();
  }
}

/** Only the bounded public NflDataset.players projection is ingested. No
 * MotherDuck connection/token, remote reader, JSON inference or Arrow coercion.
 * The factory seam allows tests to run the exact SQL against installed WASM. */
export async function createNflWasmSession(
  players: readonly NflPlayer[],
  options: {
    signal?: AbortSignal;
    timeoutMs?: number;
    queryTimeoutMs?: number;
    runtimeFactory?: (signal: AbortSignal) => Promise<NflWasmRuntime>;
  } = {},
): Promise<NflWasmSession> {
  const controller = new AbortController();
  const { signal } = controller;
  const queue = createNflQueryQueue();
  let runtime: NflWasmRuntime | undefined;
  let disposing: Promise<void> | undefined;
  const dispose = (): Promise<void> => {
    if (disposing) return disposing;
    // Mark first: abort dispatch is synchronous and re-enters this function.
    disposing = Promise.resolve().then(() => runtime?.dispose());
    queue.close();
    controller.abort();
    options.signal?.removeEventListener("abort", onAbort);
    return disposing;
  };
  const onAbort = () => {
    void dispose();
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });
  if (options.signal?.aborted) controller.abort();
  const timer = setTimeout(() => {
    void dispose();
  }, options.timeoutMs ?? 20_000);
  const source = players.slice(0, NFL_SEARCH_MAX_ROWS);
  try {
    if (signal.aborted) throw abortError();
    const creating = (options.runtimeFactory ?? browserRuntime)(signal).then(
      async (value) => {
        if (signal.aborted) {
          await value.dispose();
          throw abortError();
        }
        runtime = value;
        return value;
      },
    );
    await abortable(creating, signal);
    const connection = runtime!.connection;
    await abortable(connection.query(CREATE_TABLE), signal);
    const rows = nflSearchRows(source);
    // Batched prepared VALUES avoids JSON/CSV inference, extensions and thousands
    // of worker round trips. Empty/all-null datasets retain the explicit schema.
    for (let start = 0; start < rows.length; start += 200) {
      const batch = rows.slice(start, start + 200);
      const params = batch.flatMap((row) => [
        row.row_id,
        row.id_key,
        row.name_key,
        row.search_text,
        row.position_key,
        row.team_key,
        row.rating,
        row.passing_yards,
        row.rushing_yards,
        row.receiving_yards,
      ]);
      await abortable(
        prepared(
          connection,
          `INSERT INTO nfl_players VALUES ${batch.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`,
          params,
        ),
        signal,
      );
    }
    return {
      dispose,
      search(searchOptions) {
        // Copy normalized SQL/values now, before caller can mutate options.
        const plan = nflSearchSql(searchOptions);
        return queue.run(async () => {
          const queryTimer = setTimeout(() => {
            void dispose();
          }, options.queryTimeoutMs ?? 10_000);
          try {
            const count = await abortable(
              prepared(connection, plan.countSql, plan.countParams),
              signal,
            );
            const page = await abortable(
              prepared(connection, plan.pageSql, plan.pageParams),
              signal,
            );
            return {
              total: Number(Array.from(count.toArray())[0]?.total ?? 0),
              // Only small INTEGER ids cross the Arrow boundary. Return original
              // player objects, never JSON.stringify Arrow rows / BIGINT values.
              players: Array.from(
                page.toArray(),
                (row) => source[Number(row.row_id)],
              ),
            };
          } catch (error) {
            await dispose();
            throw error;
          } finally {
            clearTimeout(queryTimer);
          }
        });
      },
    };
  } catch (error) {
    await dispose();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Optional adapter for trusted nflread.ts plans on a caller-owned WASM
 * connection, NOT used by useNflSearch. Rebuild/validate the catalog plan before
 * executing; callers must opt into remote public access. CORS/range requests,
 * the parquet/httpfs extension and browser memory must all support the source.
 * LIMIT bounds returned rows, NOT download size: never use for browser PBP or
 * other bulk sources. Keep those server-side, publish a bounded public snapshot
 * through MotherDuck, and pass its players to the search session above.
 * Raw Arrow scalars (including BigInt) remain raw here; not a JSON API adapter.
 */
export async function executeNflWasmLoadPlan(
  connection: NflSqlConnection,
  plan: NflLoadPlan,
  options: { allowPublicRemote: true; limit: number },
): Promise<{ rows: NflRow[] }> {
  const { nflLoadPlan } = await import("./nflread");
  // The compact adapter intentionally supports only small catalog sources.
  if (!options.allowPublicRemote || !["teams", "rosters"].includes(plan.name))
    throw new Error("This loader must run server-side");
  const expected = nflLoadPlan(plan.name, {
    season: plan.season,
    format: plan.format,
  });
  if (plan.sql !== expected.sql || plan.url !== expected.url)
    throw new Error("Only unmodified NFLverse catalog plans are supported");
  const limit = Number.isFinite(options.limit)
    ? Math.max(1, Math.min(NFL_SEARCH_MAX_ROWS, Math.trunc(options.limit)))
    : NFL_SEARCH_MAX_ROWS;
  const result = await prepared(connection, `${expected.sql} LIMIT ?`, [limit]);
  return {
    rows: Array.from(result.toArray(), (row) =>
      Object.fromEntries(Object.entries(row)),
    ),
  };
}
