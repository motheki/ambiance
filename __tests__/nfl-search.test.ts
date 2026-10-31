import { createRequire } from "node:module";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { useNflSearch } from "../src/components/use-nfl-search";
import {
  createNflQueryQueue,
  NFL_SEARCH_MAX_QUERY,
  NFL_SEARCH_MAX_TOKENS,
  nflSearchSql,
  normalizeNflSearch,
  searchNflFallback,
  startNflSearchRequest,
  type NflSearchOptions,
  type NflSearchResult,
  type NflSearchState,
} from "../src/lib/nfl-search";
import {
  createNflWasmSession,
  executeNflWasmLoadPlan,
  NFL_DUCKDB_ASSETS,
  type NflSqlConnection,
  type NflWasmRuntime,
} from "../src/lib/nfl-wasm";
import { nflLoadPlan } from "../src/lib/nflread";
import type { NflPlayer } from "../src/lib/nfl-types";

const defaults: NflSearchOptions = {
  query: "",
  position: "all",
  team: "all",
  sort: "rating",
  limit: 50,
  offset: 0,
};
function player(id: string, patch: Partial<NflPlayer> = {}): NflPlayer {
  return {
    id,
    name: id,
    position: "QB",
    team: null,
    jersey: null,
    height: null,
    weight: null,
    college: null,
    headshot: null,
    status: null,
    season: 2025,
    games: null,
    passingYards: null,
    passingTds: null,
    interceptions: null,
    rushingYards: null,
    rushingTds: null,
    receivingYards: null,
    receivingTds: null,
    receptions: null,
    targets: null,
    fantasyPoints: null,
    rating: null,
    ...patch,
  };
}
const players = [
  player("z", {
    name: "José O'Neil_%",
    team: "KC",
    rating: 0,
    passingYards: 0,
  }),
  player("b", { name: "Aaron", team: "BUF", rating: 80, passingYards: 4000 }),
  player("a", { name: "Aáron", team: "KC", rating: 80, rushingYards: 300 }),
  player("c", { name: "Unrated", position: "WR", receivingYards: 500 }),
  player("d", { name: "Negative", rating: -1, passingYards: -5 }),
  player("e", { name: "😀", position: "TE", rating: Number.NaN }),
  player("f", { name: "\ue000", position: "RB", rating: Infinity }),
];
const ids = (result: NflSearchResult) => result.players.map((p) => p.id);
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const emptyTable = { toArray: () => [] };
function fakeRuntime(): NflWasmRuntime {
  const connection: NflSqlConnection = {
    query: vi.fn(async () => emptyTable),
    prepare: vi.fn(async () => ({
      query: vi.fn(async () => emptyTable),
      close: vi.fn(async () => undefined),
    })),
    close: vi.fn(async () => undefined),
  };
  return {
    connection,
    dispose: vi.fn(async () => {
      await connection.close();
    }),
  };
}

describe("bounded NFL search", () => {
  it("normalizes accents; matches every literal substring token across fields", () => {
    expect(
      ids(
        searchNflFallback(players, {
          ...defaults,
          query: "JOSE kc qb O'NEIL_%",
        }),
      ),
    ).toEqual(["z"]);
    expect(
      searchNflFallback(players, { ...defaults, query: "José BUF" }).total,
    ).toBe(0);
    expect(searchNflFallback(players, { ...defaults, query: "%" }).total).toBe(
      1,
    );
    expect(
      searchNflFallback(players, { ...defaults, team: "kc", position: "qb" })
        .total,
    ).toBe(2);
  });
  it("sorts descending, nulls last, with name/id/ordinal deterministic ties", () => {
    expect(ids(searchNflFallback(players, defaults))).toEqual([
      "a",
      "b",
      "z",
      "d",
      "c",
      "f",
      "e",
    ]);
    expect(
      ids(searchNflFallback(players, { ...defaults, sort: "name" })),
    ).toEqual(["a", "b", "z", "d", "c", "f", "e"]);
    expect(
      ids(
        searchNflFallback(players, { ...defaults, sort: "passingYards" }),
      ).slice(0, 3),
    ).toEqual(["b", "z", "d"]);
    expect(players[0].id).toBe("z"); // no in-place mutation
  });
  it("bounds query text, tokens, rows and pagination; invalid sort cannot enter SQL", () => {
    const input = normalizeNflSearch({
      ...defaults,
      query: "x ".repeat(1000),
      limit: Infinity,
      offset: -100,
    });
    expect(input.tokens).toHaveLength(NFL_SEARCH_MAX_TOKENS);
    expect(
      normalizeNflSearch({ ...defaults, query: "x".repeat(1000) }).tokens[0],
    ).toHaveLength(NFL_SEARCH_MAX_QUERY);
    expect(input.limit).toBe(50);
    expect(input.offset).toBe(0);
    expect(
      normalizeNflSearch({ ...defaults, offset: 1e9, limit: 1.9 }),
    ).toMatchObject({ offset: 4000, limit: 1 });
    const oversized = Array.from({ length: 4100 }, (_, i) => player(String(i)));
    const result = searchNflFallback(oversized, { ...defaults, limit: 9000 });
    expect(result.total).toBe(4000);
    expect(result.players).toHaveLength(50);
    const sql = nflSearchSql({
      ...defaults,
      query: "'; DROP TABLE nfl_players; -- % _",
      team: "KC' OR 1=1 --",
      sort: "name; DELETE" as NflSearchOptions["sort"],
    });
    expect(sql.pageSql).not.toMatch(/DROP|DELETE|OR 1=1/);
    expect(sql.pageSql).toContain("ORDER BY rating DESC NULLS LAST");
    expect(sql.countParams).toContain("kc' or 1=1 --");
    expect(sql.countParams).toContain("%");
    expect(sql.countParams).toContain("_");
    expect(sql.pageSql).not.toContain("LIKE");
  });
});

describe("installed DuckDB base WASM SQL parity (Node, no browser/server)", () => {
  let factory: () => Promise<NflWasmRuntime>;
  beforeAll(async () => {
    const require = createRequire(import.meta.url);
    const duckdb = await import("@duckdb/duckdb-wasm/blocking");
    const db = await duckdb.createDuckDB(
      {
        base: {
          mainModule:
            require.resolve("@duckdb/duckdb-wasm/dist/duckdb-base.wasm"),
          mainWorker:
            require.resolve("@duckdb/duckdb-wasm/dist/duckdb-node-base.worker.cjs"),
        },
      },
      new duckdb.VoidLogger(),
      duckdb.NODE_RUNTIME,
    );
    await db.instantiate();
    factory = async () => {
      db.open({ path: ":memory:", spill: false });
      const conn = db.connect();
      let closed = false;
      const connection: NflSqlConnection = {
        query: async (sql) => conn.query(sql),
        prepare: async (sql) => {
          const stmt = conn.prepare(sql);
          return {
            query: async (...params) => stmt.query(...params),
            close: async () => stmt.close(),
          };
        },
        close: async () => {
          if (!closed) {
            closed = true;
            conn.close();
          }
        },
      };
      return {
        connection,
        dispose: async () => {
          await connection.close();
          db.reset();
        },
      };
    };
  }, 30_000);

  it("runs actual prepared SQL for every sort/filter, literal injection and pagination", async () => {
    const session = await createNflWasmSession(players, {
      runtimeFactory: factory,
    });
    try {
      const sorts = [
        "rating",
        "passingYards",
        "rushingYards",
        "receivingYards",
        "name",
      ] as const;
      for (const sort of sorts) {
        for (const query of [
          "",
          "jose",
          "kc QB",
          "O'Neil_%",
          "' OR 1=1 --",
          "%",
          "_",
          "BUF aaron",
          "😀",
        ]) {
          for (const offset of [0, 1, 900]) {
            const options = { ...defaults, sort, query, offset, limit: 2 };
            const actual = await session.search(options);
            expect(actual).toEqual(searchNflFallback(players, options));
            for (const value of actual.players)
              expect(players).toContain(value);
          }
        }
      }
      for (const team of ["all", "KC", "BUF", "' OR 1=1 --", ""]) {
        for (const position of ["all", "qb", "WR"]) {
          const options = { ...defaults, team, position };
          expect(await session.search(options)).toEqual(
            searchNflFallback(players, options),
          );
        }
      }
      expect(
        (await session.search({ ...defaults, query: "jose" })).players[0],
      ).toBe(players[0]);
    } finally {
      await session.dispose();
    }
  }, 30_000);

  it("creates typed tables for empty/all-null stats, and preserves duplicate identities", async () => {
    for (const source of [[], [player("x"), player("x"), player("y")]]) {
      const session = await createNflWasmSession(source, {
        runtimeFactory: factory,
      });
      try {
        expect(await session.search(defaults)).toEqual(
          searchNflFallback(source, defaults),
        );
      } finally {
        await session.dispose();
      }
    }
  });

  it("caps ingestion at 4000 and page at 50 with multiple insert batches", async () => {
    const source = Array.from({ length: 4002 }, (_, i) =>
      player(String(i), {
        rating: i % 3 ? i % 101 : null,
        name: ["Émile", "Same", "😀", "\ue000"][i % 4],
      }),
    );
    const session = await createNflWasmSession(source, {
      runtimeFactory: factory,
    });
    try {
      for (const offset of [0, 3990, 4000]) {
        const options = { ...defaults, limit: 500, offset };
        expect(await session.search(options)).toEqual(
          searchNflFallback(source, options),
        );
      }
    } finally {
      await session.dispose();
    }
  }, 30_000);
});

describe("queue and resource lifetimes", () => {
  it("runs sequentially, survives rejection, and skips disposed queued work", async () => {
    const queue = createNflQueryQueue();
    const gate = deferred<void>();
    const events: number[] = [];
    const first = queue.run(async () => {
      events.push(1);
      await gate.promise;
      throw new Error("expected");
    });
    const firstCheck = expect(first).rejects.toThrow("expected");
    const second = queue.run(async () => {
      events.push(2);
      return 2;
    });
    await tick();
    expect(events).toEqual([1]);
    gate.resolve();
    await firstCheck;
    expect(await second).toBe(2);
    const skipped = vi.fn(async () => 3);
    const third = queue.run(skipped);
    queue.close();
    await expect(third).rejects.toThrow("closed");
    expect(skipped).not.toHaveBeenCalled();
  });

  it("closes a source once, rejects future queries and supports StrictMode's fresh lifetime", async () => {
    const first = fakeRuntime();
    const controller = new AbortController();
    const session = await createNflWasmSession([], {
      signal: controller.signal,
      runtimeFactory: async () => first,
    });
    controller.abort();
    await session.dispose();
    await session.dispose();
    expect(first.dispose).toHaveBeenCalledTimes(1);
    expect(first.connection.close).toHaveBeenCalledTimes(1);
    await expect(session.search(defaults)).rejects.toThrow("closed");
    const second = fakeRuntime();
    const replacement = await createNflWasmSession([], {
      runtimeFactory: async () => second,
    });
    expect(await replacement.search(defaults)).toEqual({
      players: [],
      total: 0,
    });
    await replacement.dispose();
    expect(second.dispose).toHaveBeenCalledTimes(1);
  });

  it("disposes on initialization failure and timeout, including late runtime creation", async () => {
    const broken = fakeRuntime();
    vi.mocked(broken.connection.query).mockRejectedValue(
      new Error("bad schema"),
    );
    await expect(
      createNflWasmSession([], { runtimeFactory: async () => broken }),
    ).rejects.toThrow("bad schema");
    expect(broken.dispose).toHaveBeenCalledTimes(1);
    const late = deferred<NflWasmRuntime>();
    await expect(
      createNflWasmSession([], {
        timeoutMs: 5,
        runtimeFactory: () => late.promise,
      }),
    ).rejects.toThrow("timed out");
    const runtime = fakeRuntime();
    late.resolve(runtime);
    await tick();
    expect(runtime.dispose).toHaveBeenCalledTimes(1);
    expect(runtime.connection.query).not.toHaveBeenCalled();
  });

  it("aborts stalled initialization and queries, closes statements after failure", async () => {
    const stalled = fakeRuntime();
    vi.mocked(stalled.connection.query).mockImplementation(
      () => new Promise(() => {}),
    );
    await expect(
      createNflWasmSession([], {
        timeoutMs: 5,
        runtimeFactory: async () => stalled,
      }),
    ).rejects.toThrow("timed out");
    expect(stalled.dispose).toHaveBeenCalledTimes(1);
    const runtime = fakeRuntime();
    const close = vi.fn(async () => undefined);
    vi.mocked(runtime.connection.prepare).mockResolvedValue({
      query: async () => {
        throw new Error("query failed");
      },
      close,
    });
    const session = await createNflWasmSession([], {
      runtimeFactory: async () => runtime,
    });
    await expect(session.search(defaults)).rejects.toThrow("query failed");
    expect(close).toHaveBeenCalledTimes(1);
    expect(runtime.dispose).toHaveBeenCalledTimes(1);
    const slow = fakeRuntime();
    vi.mocked(slow.connection.prepare).mockImplementation(
      () => new Promise(() => {}),
    );
    const slowSession = await createNflWasmSession([], {
      queryTimeoutMs: 5,
      runtimeFactory: async () => slow,
    });
    await expect(slowSession.search(defaults)).rejects.toThrow("timed out");
    expect(slow.dispose).toHaveBeenCalledTimes(1);
  });
});

describe("browser runtime ownership (mock workers, no browser)", () => {
  afterEach(() => {
    vi.doUnmock("@duckdb/duckdb-wasm");
    vi.unstubAllGlobals();
  });

  function mockBrowser() {
    const runtime = fakeRuntime();
    const terminate = vi.fn();
    const worker = vi.fn(
      class {
        terminate = terminate;
      },
    );
    const instantiate = vi.fn(async () => null);
    const terminateDb = vi.fn(async () => undefined);
    const selectBundle = vi.fn(async () => ({
      mainModule: NFL_DUCKDB_ASSETS.wasm,
      mainWorker: NFL_DUCKDB_ASSETS.worker,
      pthreadWorker: null,
    }));
    vi.stubGlobal("window", { location: { origin: "https://example.test" } });
    vi.stubGlobal("Worker", worker);
    vi.doMock("@duckdb/duckdb-wasm", () => ({
      selectBundle,
      VoidLogger: class {},
      AsyncDuckDB: class {
        instantiate = instantiate;
        open = vi.fn(async () => undefined);
        connect = vi.fn(async () => runtime.connection);
        terminate = terminateDb;
      },
    }));
    return {
      runtime,
      worker,
      terminate,
      instantiate,
      terminateDb,
      selectBundle,
    };
  }

  it("uses only pinned same-origin base assets and closes/terminates on abort", async () => {
    const mock = mockBrowser();
    const controller = new AbortController();
    const session = await createNflWasmSession([], {
      signal: controller.signal,
    });
    expect(mock.selectBundle).toHaveBeenCalledWith({
      base: {
        mainModule: NFL_DUCKDB_ASSETS.wasm,
        mainWorker: NFL_DUCKDB_ASSETS.worker,
      },
    });
    expect(mock.worker).toHaveBeenCalledTimes(1);
    expect(mock.worker).toHaveBeenCalledWith(NFL_DUCKDB_ASSETS.worker);
    expect(mock.instantiate).toHaveBeenCalledWith(
      `https://example.test${NFL_DUCKDB_ASSETS.wasm}`,
    );
    controller.abort();
    await session.dispose();
    expect(mock.runtime.connection.close).toHaveBeenCalledTimes(1);
    expect(mock.terminateDb).toHaveBeenCalledTimes(1);
    expect(mock.terminate).toHaveBeenCalledTimes(1);
  });

  it("terminates workers when instantiation fails or hangs", async () => {
    const mock = mockBrowser();
    mock.instantiate.mockRejectedValueOnce(new Error("WASM unsupported"));
    await expect(createNflWasmSession([])).rejects.toThrow("WASM unsupported");
    expect(mock.terminate).toHaveBeenCalledTimes(1);
    mock.instantiate.mockImplementationOnce(() => new Promise(() => {}));
    await expect(createNflWasmSession([], { timeoutMs: 5 })).rejects.toThrow(
      "timed out",
    );
    await tick();
    expect(mock.terminate).toHaveBeenCalledTimes(2);
    expect(mock.runtime.connection.close).not.toHaveBeenCalled();
  });

  it("forces termination even when graceful connection close hangs", async () => {
    const mock = mockBrowser();
    vi.mocked(mock.runtime.connection.close).mockImplementation(
      () => new Promise(() => {}),
    );
    const session = await createNflWasmSession([]);
    await session.dispose();
    expect(mock.terminate).toHaveBeenCalledTimes(1);
  });

  it("does not create workers or scan data during server rendering", () => {
    const mock = mockBrowser();
    const source = new Proxy(players, {
      get(target, key, receiver) {
        if (["slice", "map", "filter", "sort"].includes(String(key)))
          throw new Error("render-time scan");
        return Reflect.get(target, key, receiver);
      },
    });
    function Probe() {
      return createElement("span", null, useNflSearch(source, defaults).engine);
    }
    expect(renderToString(createElement(Probe))).toBe("<span>loading</span>");
    expect(mock.worker).not.toHaveBeenCalled();
    expect(mock.selectBundle).not.toHaveBeenCalled();
  });
});

describe("request publication", () => {
  it("suppresses stale results and failures, including cleanup before initialization", async () => {
    for (const fail of [false, true]) {
      const result = deferred<NflSearchResult>();
      const publish = vi.fn();
      const stop = startNflSearchRequest(
        players,
        defaults,
        Promise.resolve({ search: () => result.promise }),
        publish,
      );
      await tick();
      expect(publish).toHaveBeenCalledTimes(1); // loading only
      stop();
      if (fail) result.reject(new Error("old request"));
      else result.resolve({ players, total: players.length });
      await tick();
      expect(publish).toHaveBeenCalledTimes(1);
    }
    const search = vi.fn();
    const publish = vi.fn();
    startNflSearchRequest(
      players,
      defaults,
      Promise.resolve({ search }),
      publish,
    )();
    await tick();
    expect(search).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it("labels failure fallback explicitly with a sanitized error and identical results", async () => {
    const states: NflSearchState[] = [];
    startNflSearchRequest(
      players,
      defaults,
      Promise.resolve({
        search: async () => {
          throw new Error("private driver detail");
        },
      }),
      (state) => states.push(state),
    );
    await tick();
    expect(states.at(-1)).toEqual({
      ...searchNflFallback(players, defaults),
      loading: false,
      engine: "fallback",
      error: "DuckDB local search is unavailable. Using JavaScript fallback.",
    });
    expect(JSON.stringify(states)).not.toContain("private driver detail");
  });
});

it("optional WASM loader adapter rejects bulk or altered plans before SQL", async () => {
  const runtime = fakeRuntime();
  const options = { allowPublicRemote: true as const, limit: 20 };
  await expect(
    executeNflWasmLoadPlan(
      runtime.connection,
      nflLoadPlan("pbp", { season: 2025 }),
      options,
    ),
  ).rejects.toThrow("server-side");
  await expect(
    executeNflWasmLoadPlan(
      runtime.connection,
      { ...nflLoadPlan("teams"), sql: "DROP TABLE nfl_players" },
      options,
    ),
  ).rejects.toThrow("unmodified");
  expect(runtime.connection.prepare).not.toHaveBeenCalled();
  await executeNflWasmLoadPlan(
    runtime.connection,
    nflLoadPlan("teams"),
    options,
  );
  expect(runtime.connection.prepare).toHaveBeenCalledWith(
    `${nflLoadPlan("teams").sql} LIMIT ?`,
  );
});
