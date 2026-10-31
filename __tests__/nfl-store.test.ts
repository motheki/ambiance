import { expect, it, vi } from "vitest";
import { createNflStore, NFL_SQL, probeNflSource } from "../src/lib/nfl-store";
import { nflLoadPlan, NflError } from "../src/lib/nflread";
import type { NflRow } from "../src/lib/nflread";
import type { Environment, SqlClient } from "../src/lib/motherduck";

const environment: Environment = {
  AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
  AMBIANCE_MOTHERDUCK_DATABASE: "my_db",
  AMBIANCE_MOTHERDUCK_TOKEN: "test-token-not-real",
};
function warehouse() {
  const columns =
    "gsis_id display_name height weight college_name headshot season smart_id esb_id team position full_name week status jersey_number game_id game_type gameday home_team away_team home_score away_score team_abbr team_name team_conf team_division team_logo_espn season_type player_id player_display_name recent_team games passing_yards passing_tds passing_interceptions rushing_yards rushing_tds receiving_yards receiving_tds receptions targets fantasy_points".split(
      " ",
    );
  const source: Record<string, NflRow[]> = {
    players: [{ gsis_id: "p1", display_name: "One" }],
    teams: [{ team_abbr: "LA", team_name: "Los Angeles Rams" }],
    rosters: [
      {
        season: 2025,
        gsis_id: "p1",
        full_name: "One",
        position: "QB",
        team: "LA",
        status: "ACT",
        week: 18,
      },
    ],
    schedules: [
      {
        season: 2025,
        game_id: "2025_01_LA_LA",
        game_type: "REG",
        week: 1,
        gameday: "2025-09-01",
        home_team: "LA",
        away_team: "LA",
        home_score: 0,
        away_score: 0,
      },
    ],
    player_stats: [
      {
        season: 2025,
        season_type: "REG",
        player_id: "p1",
        games: 4,
        passing_yards: 100,
        fantasy_points: 20,
      },
    ],
  };
  const state = {
    head: null as NflRow | null,
    fence: true,
    failure: "",
    exists: true,
  };
  const query = vi.fn(
    async (sql: string, args: unknown[] = []): Promise<{ rows: NflRow[] }> => {
      if (state.failure && sql.includes(state.failure))
        throw new Error("internal password=secret SQL failure");
      if (sql === NFL_SQL.guard)
        return { rows: state.fence ? [{ epoch: 1 }] : [] };
      if (sql.startsWith("DESCRIBE"))
        return { rows: columns.map((column_name) => ({ column_name })) };
      if (sql.includes("count(*) AS n"))
        return { rows: [{ n: 1, fingerprint: String(args[1]) }] };
      if (sql.includes("AS row_json") && sql.includes("source_name=$2"))
        return {
          rows: source[String(args[1])].map((r) => ({
            row_json: JSON.stringify(r),
          })),
        };
      if (
        sql.includes("AS row_json") &&
        sql.includes("p.source_name='players'")
      )
        return {
          rows: source.players.map((r) => ({ row_json: JSON.stringify(r) })),
        };
      if (sql === NFL_SQL.head) return { rows: state.head ? [state.head] : [] };
      if (sql.startsWith('INSERT INTO "my_db"."nfl"."analytics_snapshots"'))
        state.head = {
          content_hash: args[3],
          dataset_json: args[4],
          snapshot_id: args[0],
        };
      if (sql.includes("information_schema.tables"))
        return { rows: state.exists ? [{ "1": 1 }] : [] };
      if (sql.startsWith("SELECT s.dataset_json"))
        return {
          rows: state.head ? [{ ...state.head, seasons: "[2025]" }] : [],
        };
      return { rows: [] };
    },
  );
  const client: SqlClient = {
    connect: vi.fn(async () => {}),
    query,
    end: vi.fn(async () => {}),
  };
  const probe = vi.fn(async () => true);
  const clientFactory = vi.fn(() => client);
  return {
    state,
    source,
    query,
    client,
    probe,
    clientFactory,
    store: createNflStore({ environment, clientFactory, probe }),
  };
}

it("read returns null without configuration or head and never migrates/writes", async () => {
  const factory = vi.fn();
  expect(
    await createNflStore({
      environment: {},
      clientFactory: factory,
    }).getDataset(),
  ).toBeNull();
  expect(factory).not.toHaveBeenCalled();
  const w = warehouse();
  w.state.exists = false;
  expect(await w.store.getDataset()).toBeNull();
  expect(w.query.mock.calls.every(([sql]) => sql.startsWith("SELECT"))).toBe(
    true,
  );
  expect(w.client.end).toHaveBeenCalledOnce();
});
it("rejects invalid arguments before connection and requires exactly my_db", async () => {
  const w = warehouse();
  await expect(w.store.importSeasons([2024])).rejects.toMatchObject({
    code: "INVALID_SEASON",
  });
  await expect(w.store.importSeasons([2025, 2025])).rejects.toMatchObject({
    code: "INVALID_IMPORT",
  });
  expect(w.clientFactory).not.toHaveBeenCalled();
  await expect(
    createNflStore({
      environment: { ...environment, AMBIANCE_MOTHERDUCK_DATABASE: "other" },
      clientFactory: w.clientFactory,
    }).importSeasons(),
  ).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
  expect(w.clientFactory).not.toHaveBeenCalled();
});
it("bulk lands raw/staging and atomically publishes only after guard; reapply is idempotent", async () => {
  const w = warehouse();
  const result = await w.store.importSeasons([2025]);
  expect(result.published).toHaveLength(1);
  const sql = w.query.mock.calls.map(([s]) => s);
  expect(sql.indexOf(NFL_SQL.guard)).toBeLessThan(
    sql.findIndex((s) => s.startsWith("DESCRIBE")),
  );
  expect(sql.indexOf(NFL_SQL.publish)).toBeGreaterThan(
    sql.findIndex((s) =>
      s.includes('INSERT INTO "my_db"."nfl"."staging_players"'),
    ),
  );
  expect(sql.at(-1)).toBe("COMMIT");
  expect(sql.some((s) => s.includes("json_each"))).toBe(true);
  expect(sql.some((s) => s.includes("to_json(r)"))).toBe(true);
  expect(sql.join(" ")).not.toMatch(/"ambiance"|drafts|archives/);
  expect(w.clientFactory).toHaveBeenCalledWith(
    expect.objectContaining({
      ssl: { rejectUnauthorized: true },
      database: "my_db",
    }),
  );
  const first = w.state.head!.snapshot_id;
  w.query.mockClear();
  const second = await w.store.importSeasons([2025]);
  expect(second.unchanged).toEqual([2025]);
  expect(second.published).toEqual([]);
  expect(w.state.head!.snapshot_id).toBe(first);
  expect(w.query.mock.calls.some(([s]) => s === NFL_SQL.publish)).toBe(false);
  expect((await w.store.getDataset())?.players).toHaveLength(1);
});
it("stale invocation fails at lock before source network or raw writes", async () => {
  const w = warehouse();
  w.state.fence = false;
  await expect(w.store.importSeasons([2025])).rejects.toMatchObject({
    code: "IMPORT_CONFLICT",
  });
  expect(w.probe).not.toHaveBeenCalled();
  expect(w.query.mock.calls.some(([s]) => s.includes("read_parquet"))).toBe(
    false,
  );
  expect(w.query).toHaveBeenLastCalledWith("ROLLBACK");
  expect(w.client.end).toHaveBeenCalledOnce();
  expect(NFL_SQL.guard).toContain("last_started_at <= CAST($1 AS TIMESTAMPTZ)");
});
it("concurrent MVCC conflicts are sanitized and close their connection", async () => {
  const w = warehouse();
  w.query.mockImplementationOnce(async () => {
    throw { code: "40001", message: "secret" };
  });
  await expect(w.store.importSeasons([2025])).rejects.toMatchObject({
    code: "IMPORT_CONFLICT",
    status: 409,
  });
  expect(w.client.end).toHaveBeenCalledOnce();
});
it("source/schema failures and unknown COMMIT outcome never auto-retry or publish partial data", async () => {
  const w = warehouse();
  w.source.player_stats[0].season = 2024;
  await expect(w.store.importSeasons([2025])).rejects.toBeInstanceOf(NflError);
  expect(w.query).toHaveBeenLastCalledWith("ROLLBACK");
  expect(w.query.mock.calls.some(([s]) => s === NFL_SQL.publish)).toBe(false);
  const failed = warehouse();
  failed.state.failure = "COMMIT";
  await expect(failed.store.importSeasons([2025])).rejects.toMatchObject({
    code: "BACKEND_UNAVAILABLE",
  });
  expect(failed.query.mock.calls.filter(([s]) => s === "COMMIT")).toHaveLength(
    1,
  );
  expect(failed.query.mock.calls.some(([s]) => s === "ROLLBACK")).toBe(false);
  expect(failed.client.end).toHaveBeenCalledOnce();
});
it("missing season is not fabricated; transient source failure is not treated as empty", async () => {
  const w = warehouse();
  w.probe.mockResolvedValue(false);
  const result = await w.store.importSeasons([2025]);
  expect(result.unavailable).toEqual([2025]);
  expect(result.published).toEqual([]);
  expect(w.query.mock.calls.some(([s]) => s === NFL_SQL.publish)).toBe(false);
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    fetch.mockResolvedValue(new Response(null, { status: 404 }));
    expect(await probeNflSource(nflLoadPlan("rosters", { season: 2025 }))).toBe(
      false,
    );
    fetch.mockResolvedValue(new Response(null, { status: 503 }));
    await expect(
      probeNflSource(nflLoadPlan("rosters", { season: 2025 })),
    ).rejects.toMatchObject({ code: "SOURCE_UNAVAILABLE" });
  } finally {
    fetch.mockRestore();
  }
});
it("corrupt stored JSON cannot leak fields or raw driver failures", async () => {
  const w = warehouse();
  w.state.head = { dataset_json: '{"secret":"do-not-forward"}' };
  await expect(w.store.getDataset()).rejects.toMatchObject({
    code: "BACKEND_UNAVAILABLE",
    message: "NFL data is temporarily unavailable.",
  });
});
