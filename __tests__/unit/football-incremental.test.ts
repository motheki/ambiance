import { expect, test } from "bun:test";
import { atomic, type SqlClient } from "../../src/lib/motherduck";
import {
  collectBatch,
  createFootballImporter,
  publishBatch,
  type ImportBatch,
} from "../../src/lib/football/ingest";
import { createEspnClient } from "../../src/lib/football/espn";
import { STAGE, RAW, VALIDATE_SQL, MODELS } from "../../src/lib/football/sql";
import { page, summary } from "../fixtures/football";

type Row = Record<string, unknown>;
// Stateful SQL-contract double, not a DuckDB interpreter. It models the durable
// rows involved in these regressions and checks the emitted predicates/binds.
// Parent separately verifies the actual SQL engine and rollback behavior.
function warehouse() {
  let state = {
    epoch: 0,
    games: [] as Row[],
    game_players: [] as Row[],
    game_teams: [] as Row[],
    checkpoints: [] as Row[],
    coverage: [] as Row[],
    raw: [] as Row[],
  };
  let snapshot: typeof state | undefined;
  let fail: string | undefined;
  const statements: { sql: string; values: unknown[] }[] = [];
  const client: SqlClient = {
    connect: async () => {},
    end: async () => {},
    query: async (sql, values = []) => {
      statements.push({ sql, values });
      if (fail && sql.includes(fail))
        throw Error("injected publication failure");
      const rows = (rows: Row[] = []) => ({ rows });
      if (sql === "BEGIN TRANSACTION") {
        snapshot = structuredClone(state);
        return rows();
      }
      if (sql === "ROLLBACK") {
        if (snapshot) state = snapshot;
        snapshot = undefined;
        return rows();
      }
      if (sql === "COMMIT") {
        snapshot = undefined;
        return rows();
      }
      if (sql.startsWith(`UPDATE ${STAGE}.writer`)) {
        if (values.length && values[0] !== state.epoch) return rows();
        return rows([{ epoch: ++state.epoch }]);
      }
      if (sql.startsWith("SELECT epoch")) return rows([{ epoch: state.epoch }]);
      if (sql.startsWith("SELECT season_type,complete,last_epoch"))
        return rows(state.checkpoints.filter((r) => r.season === values[0]));
      if (sql.startsWith("SELECT * FROM") && sql.includes(".checkpoints"))
        return rows(
          state.checkpoints.filter(
            (r) => r.season === values[0] && r.season_type === values[1],
          ),
        );
      if (sql.startsWith("SELECT count(*) AS conflicts")) {
        const ids = JSON.parse(String(values[2])) as string[];
        return rows([
          {
            conflicts: state.games.filter(
              (g) =>
                ids.includes(String(g.id)) &&
                (g.season !== values[0] || g.season_type !== values[1]),
            ).length,
          },
        ]);
      }
      for (const [table, key] of [
        ["game_players", "game_id"],
        ["game_teams", "game_id"],
        ["games", "id"],
      ] as const) {
        if (sql.startsWith(`DELETE FROM ${STAGE}.${table} WHERE`)) {
          expect(sql).toContain("WHERE season=$1 AND season_type=$2 AND");
          expect(sql).toContain(
            `${key} NOT IN (SELECT json_extract_string(value, '$') FROM (SELECT $4::JSON AS document) input, LATERAL json_each(input.document))`,
          );
          expect(sql).toContain("$4::JSON IS NOT NULL");
          const refresh = new Set(JSON.parse(String(values[2])) as string[]);
          const index =
            values[3] === null
              ? null
              : new Set(JSON.parse(String(values[3])) as string[]);
          state[table] = state[table].filter(
            (r) =>
              !(
                r.season === values[0] &&
                r.season_type === values[1] &&
                (refresh.has(String(r[key])) ||
                  (index !== null && !index.has(String(r[key]))))
              ),
          );
          return rows();
        }
        if (sql.startsWith(`INSERT INTO ${STAGE}.${table} SELECT`)) {
          for (const r of JSON.parse(String(values[0])))
            state[table].push({
              ...r,
              season_type: r.seasonType,
              ...(key === "game_id" ? { game_id: r.gameId } : {}),
            });
          return rows();
        }
      }
      if (sql.startsWith(`INSERT INTO ${RAW}.documents`)) {
        state.raw.push(...JSON.parse(String(values[0])));
        return rows();
      }
      if (sql.startsWith(`DELETE FROM ${STAGE}.checkpoints`)) {
        state.checkpoints = state.checkpoints.filter(
          (r) => !(r.season === values[0] && r.season_type === values[1]),
        );
        return rows();
      }
      if (sql.startsWith(`INSERT INTO ${STAGE}.checkpoints`)) {
        expect(sql).toContain("updated_at,last_epoch)");
        state.checkpoints.push({
          season: values[0],
          season_type: values[1],
          index_hash: values[2],
          next_offset: values[3],
          complete: values[4],
          updated_at: "same-clock-tick",
          last_epoch: values[6],
        });
        return rows();
      }
      if (sql.startsWith(`DELETE FROM ${STAGE}.coverage`)) {
        state.coverage = state.coverage.filter(
          (r) => !(r.season === values[0] && r.season_type === values[1]),
        );
        return rows();
      }
      if (sql.startsWith(`INSERT INTO ${STAGE}.coverage`)) {
        state.coverage.push({
          season: values[0],
          season_type: values[1],
          status: values[2],
          expected_games: values[3],
          imported_games: state.games.filter(
            (r) => r.season === values[0] && r.season_type === values[1],
          ).length,
        });
        return rows();
      }
      if (sql.startsWith("SELECT status"))
        return rows(
          state.coverage.filter(
            (r) => r.season === values[0] && r.season_type === values[1],
          ),
        );
      if (sql === VALIDATE_SQL)
        return rows([
          {
            failures:
              state.coverage.filter(
                (r) =>
                  r.expected_games !== null &&
                  Number(r.imported_games) > Number(r.expected_games),
              ).length +
              state.games.length -
              new Set(state.games.map((g) => g.id)).size,
          },
        ]);
      return rows();
    },
  };
  return {
    client,
    statements,
    get state() {
      return state;
    },
    failAt: (sql?: string) => {
      fail = sql;
    },
  };
}
const year = new Date().getUTCFullYear() - 1;
function source(
  indexes: Record<number, string[]>,
  season = year,
  unsupported = false,
) {
  const requests: string[] = [];
  const client = createEspnClient({
    now: () => 0,
    sleep: async () => {},
    deadline: 1_000_000,
    fetch: async (input) => {
      requests.push(input);
      const u = new URL(input);
      const type = u.pathname.match(/types\/(\d)\/events$/)?.[1];
      if (type)
        return unsupported
          ? new Response(null, { status: 404 })
          : Response.json(page(indexes[Number(type)] ?? []));
      const id = u.searchParams.get("event");
      if (id) {
        const s = summary(id, season);
        s.header.season.type = Number(id[0]);
        return Response.json(s);
      }
      throw Error(`Unexpected offline fixture request ${input}`);
    },
  });
  return { client, requests };
}
const environment = {
  AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
  AMBIANCE_MOTHERDUCK_DATABASE: "my_db",
  AMBIANCE_MOTHERDUCK_TOKEN: "test",
};
const collect = (ids: string[], previous?: ImportBatch["checkpoint"]) =>
  collectBatch(source({ 2: ids }).client, year, 2, 50, previous);
async function publish(w: ReturnType<typeof warehouse>, b: ImportBatch) {
  await atomic(w.client, () => publishBatch(w.client, b, w.state.epoch));
}

test("exact-budget REG completion cannot starve POST/PRE; completed corrections rotate durably", async () => {
  const w = warehouse();
  const indexes = { 2: ["201", "202"], 3: ["301", "302"], 1: ["101", "102"] };
  const runs: number[][] = [];
  for (let i = 0; i < 6; i++) {
    // New importer/source every invocation: fairness cannot rely on process RAM.
    const importer = createFootballImporter({
      environment,
      clientFactory: () => w.client,
      sourceFactory: () => source(indexes).client,
    });
    runs.push(
      (await importer({ from: year, to: year, maxGames: 2, resume: true })).map(
        (r) => r.seasonType,
      ),
    );
  }
  expect(runs).toEqual([[2], [3], [1], [2], [3], [1]]);
  expect(w.state.checkpoints.map((c) => c.last_epoch).sort()).toEqual([
    4, 5, 6,
  ]);
  expect(new Set(w.state.checkpoints.map((c) => c.updated_at)).size).toBe(1);
});
test("partial scans retain their cursor while unfinished types get turns", async () => {
  const w = warehouse();
  const indexes = {
    2: ["201", "202", "203", "204"],
    3: ["301", "302"],
    1: ["101", "102"],
  };
  const runs: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const importer = createFootballImporter({
      environment,
      clientFactory: () => w.client,
      sourceFactory: () => source(indexes).client,
    });
    runs.push(
      (await importer({ from: year, to: year, maxGames: 2, resume: true })).map(
        (r) => r.seasonType,
      ),
    );
  }
  expect(runs).toEqual([[2], [3], [1], [2]]);
  expect(
    w.state.checkpoints.find((r) => r.season_type === 2)?.next_offset,
  ).toBe(4);
  expect(w.state.games).toHaveLength(8);
});
test("a continually growing REG correction scan cannot starve completed POST/PRE refreshes", async () => {
  const w = warehouse();
  const indexes = { 2: ["201", "202"], 3: ["301", "302"], 1: ["101", "102"] };
  const runs: number[][] = [];
  for (let i = 0; i < 9; i++) {
    if (i >= 3) indexes[2].push(String(210 + i));
    const importer = createFootballImporter({
      environment,
      clientFactory: () => w.client,
      sourceFactory: () => source(indexes).client,
    });
    runs.push(
      (await importer({ from: year, to: year, maxGames: 2, resume: true })).map(
        (r) => r.seasonType,
      ),
    );
  }
  expect(runs).toEqual([[2], [3], [1], [2], [3], [1], [2], [3], [1]]);
  expect(w.state.checkpoints.find((c) => c.season_type === 2)?.complete).toBe(
    false,
  );
});
test("shrinking a validated index prunes obsolete games and dependencies before coverage validation", async () => {
  const w = warehouse();
  const first = await collect(["201", "202"]);
  await publish(w, first);
  const rawBefore = structuredClone(w.state.raw);
  // Distinct events belonging to other season/type scopes must survive reconciliation.
  w.state.games.push(
    { id: "203", season: year - 1, season_type: 2 },
    { id: "301", season: year, season_type: 3 },
  );
  w.state.game_players.push(
    { game_id: "203", season: year - 1, season_type: 2 },
    { game_id: "301", season: year, season_type: 3 },
  );
  w.state.game_teams.push(
    { game_id: "203", season: year - 1, season_type: 2 },
    { game_id: "301", season: year, season_type: 3 },
  );
  const shrink = await collect(["201"], first.checkpoint);
  expect(shrink.indexIds).toEqual(["201"]);
  expect(shrink.validations.some((v) => v.code === "INDEX_CHANGED")).toBe(true);
  await publish(w, shrink);
  expect(w.state.games.map((g) => g.id).sort()).toEqual(["201", "203", "301"]);
  for (const table of ["game_players", "game_teams"] as const)
    expect(w.state[table].map((g) => g.game_id).sort()).toEqual([
      "201",
      "203",
      "301",
    ]);
  expect(w.state.coverage[0].imported_games).toBe(1);
  expect(w.state.coverage[0].expected_games).toBe(1);
  expect(w.state.raw.slice(0, rawBefore.length)).toEqual(rawBefore);
  expect(w.statements.some((s) => s.sql.startsWith(`DELETE FROM ${RAW}`))).toBe(
    false,
  );
  for (const model of MODELS)
    expect(w.statements.some((s) => s.sql === model)).toBe(true);
  await publish(w, shrink);
  expect(w.state.games).toHaveLength(3); // idempotent
});
test("unsupported index preserves observations; a validated empty index removes only its period", async () => {
  const w = warehouse();
  await publish(w, await collect(["201", "202"]));
  const unavailable = await collectBatch(
    source({}, year, true).client,
    year,
    2,
    1,
  );
  expect(unavailable.indexIds).toBeNull();
  await publish(w, unavailable);
  expect(w.state.games).toHaveLength(2);
  await publish(w, await collect([]));
  expect(w.state.games).toEqual([]);
  expect(w.state.game_players).toEqual([]);
  expect(w.state.game_teams).toEqual([]);
  expect(w.state.coverage[0].imported_games).toBe(0);
  expect(w.state.coverage[0].expected_games).toBe(0);
});
test("failed shrink rolls back deletions, coverage, raw append and durable scheduling epoch", async () => {
  const w = warehouse();
  const first = await collect(["201", "202"]);
  await publish(w, first);
  const before = structuredClone(w.state);
  const shrink = await collect(["201"], first.checkpoint);
  w.failAt(VALIDATE_SQL);
  await expect(publish(w, shrink)).rejects.toThrow();
  expect(w.state).toEqual(before);
  w.failAt();
  await publish(w, shrink);
  expect(w.state.checkpoints[0].last_epoch).toBe(2);
});
test("an incoming event ID owned by another season or type fails closed without stealing it", async () => {
  for (const other of [
    { season: year - 1, season_type: 2 },
    { season: year, season_type: 3 },
  ]) {
    const w = warehouse();
    w.state.games.push({ id: "201", ...other });
    const before = structuredClone(w.state);
    await expect(publish(w, await collect(["201"]))).rejects.toThrow();
    expect(w.state).toEqual(before);
  }
});
test("malformed or truncated indexes never reach destructive publication", async () => {
  const bad = createEspnClient({
    fetch: async () => Response.json(page(["201"], 2, 1, 100)),
    now: () => 0,
    sleep: async () => {},
    deadline: 10000,
  });
  await expect(collectBatch(bad, year, 2, 1)).rejects.toThrow();
  const w = warehouse();
  const batch = await collect(["201"]);
  batch.indexIds = [];
  await expect(publish(w, batch)).rejects.toThrow();
  expect(w.state.games).toEqual([]);
  expect(w.state.epoch).toBe(0);
});
test("full index reconciliation stays bounded: three bulk deletes, no per-event SQL", async () => {
  const w = warehouse();
  const small = await collect(["201"]);
  await publish(w, small);
  const smallQueries = w.statements.length;
  const large = {
    ...small,
    expected: 2000,
    indexIds: Array.from({ length: 2000 }, (_, i) => String(201 + i)),
  };
  w.statements.length = 0;
  await publish(w, large);
  expect(w.statements.length).toBe(smallQueries);
  expect(
    w.statements.filter((s) => s.sql.startsWith(`DELETE FROM ${STAGE}.game`)),
  ).toHaveLength(3);
  const tooLarge = {
    ...large,
    expected: 2001,
    indexIds: [...large.indexIds, "99999"],
  };
  await expect(publish(w, tooLarge)).rejects.toThrow();
  const oversized = createEspnClient({
    fetch: async () => Response.json(page(tooLarge.indexIds, 2001, 1, 2001)),
    now: () => 0,
    sleep: async () => {},
    deadline: 10000,
  });
  await expect(collectBatch(oversized, year, 2, 1)).rejects.toThrow();
});
