import { expect, mock, test } from "bun:test";
import { createNflStore } from "../../src/lib/nfl-store";
import type { SqlClient } from "../../src/lib/motherduck";
import { environment } from "../fixtures/environment";

function harness(options: { ready?: boolean; tooMany?: boolean } = {}) {
  const calls: { sql: string; values?: unknown[] }[] = [];
  const client: SqlClient = {
    connect: mock(async () => {}),
    end: mock(async () => {}),
    query: mock(async (sql: string, values?: unknown[]) => {
      calls.push({ sql, values });
      if (!/^(SELECT|BEGIN TRANSACTION|COMMIT|ROLLBACK)\b/.test(sql))
        throw new Error(`Serving attempted a write: ${sql}`);
      if (sql.includes("duckdb_tables()"))
        return { rows: [{ count: options.ready === false ? 0 : 1 }] };
      if (sql.startsWith("SELECT DISTINCT season"))
        return { rows: [{ season: 2025 }] };
      if (
        sql.startsWith("SELECT payload") &&
        sql.includes('"football_analytics".players')
      ) {
        return {
          rows: Array.from({ length: options.tooMany ? 4001 : 1 }, () => ({
            payload: JSON.stringify({
              id: "3139477",
              name: "Fixture Player",
              season: 2025,
              team: null,
              position: "QB",
              rating: null,
            }),
          })),
        };
      }
      if (sql.startsWith("SELECT count(*) AS total"))
        return { rows: [{ total: 1 }] };
      if (sql.includes("max(observed_at)"))
        return { rows: [{ updated_at: "2025-10-01T00:00:00Z" }] };
      return { rows: [] };
    }),
  };
  const factory = mock(() => client);
  return {
    store: createNflStore({ environment, clientFactory: factory }),
    factory,
    client,
    calls,
  };
}
test("an empty warehouse is a read-only absence, not fabricated data or automatic ingestion", async () => {
  const h = harness({ ready: false });
  expect(await h.store.getDataset()).toBeNull();
  expect(await h.store.getAvailableSeasons()).toEqual([]);
  expect(await h.store.searchPlayers({ query: "player" })).toEqual({
    players: [],
    total: 0,
    hasMore: false,
  });
  expect(
    h.calls.every(({ sql }) => /^(SELECT|BEGIN TRANSACTION|COMMIT)/.test(sql)),
  ).toBe(true);
  expect(h.client.end).toHaveBeenCalledTimes(3);
});
test("attribution inventory groups receipts without fetching player or game payloads", async () => {
  const statements: string[] = [];
  const client: SqlClient = {
    connect: async () => {},
    end: async () => {},
    query: async (sql) => {
      statements.push(sql);
      if (sql.includes("duckdb_tables")) return { rows: [{ count: 1 }] };
      if (sql.includes("GROUP BY repository,family"))
        return {
          rows: [
            {
              repository: "nflverse-data",
              family: "pbp",
              rows: "500",
              url: "https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_2025.parquet",
              retrieved_at: "2026-10-31T20:00:00Z",
              license: "CC-BY-4.0",
            },
          ],
        };
      return { rows: [] };
    },
  };
  const result = await createNflStore({
    environment,
    clientFactory: () => client,
  }).getDataSources();
  expect(result.sources[0]).toMatchObject({
    name: "nflverse-data · pbp",
    rows: 500,
    url: "https://github.com/nflverse/nflverse-data/releases/tag/pbp",
  });
  expect(result.updatedAt).toBe("2026-10-31T20:00:00Z");
  expect(statements.some((sql) => sql.includes("SELECT payload"))).toBe(false);
  expect(statements.at(-1)).toBe("COMMIT");
});
test("published rows retain ESPN identity, unknown stats and explicit coverage without writes", async () => {
  const h = harness();
  const data = await h.store.getDataset(2025);
  expect(data).toMatchObject({
    schemaVersion: 1,
    season: 2025,
    seasons: [2025],
    coverage: [],
    sources: [],
  });
  expect(data?.players[0]).toMatchObject({
    id: "3139477",
    team: null,
    passingYards: null,
    rushingYards: null,
    receivingYards: null,
    games: null,
    rating: null,
  });
  expect(h.calls[0].sql).toBe("BEGIN TRANSACTION");
  expect(h.calls.at(-1)?.sql).toBe("COMMIT");
  expect(
    h.calls
      .filter(({ sql }) => sql.includes("WHERE season=$1"))
      .every(({ values }) => values?.[0] === 2025),
  ).toBe(true);
  expect(h.client.end).toHaveBeenCalledTimes(1);
});
test("snapshot reads never overlap queries on one PG checkout", async () => {
  const h = harness();
  const query = h.client.query;
  let active = 0;
  let peak = 0;
  h.client.query = async (sql, values) => {
    active++;
    peak = Math.max(peak, active);
    try {
      await Promise.resolve();
      return await query(sql, values);
    } finally {
      active--;
    }
  };
  expect((await h.store.getDataset(2025))?.season).toBe(2025);
  expect(peak).toBe(1);
  expect(h.calls.at(-1)?.sql).toBe("COMMIT");
});
test("invalid seasons and ESPN identities cannot open a database connection", async () => {
  const h = harness();
  await expect(h.store.getDataset(1919)).rejects.toMatchObject({
    code: "INVALID_SEASON",
  });
  await expect(h.store.getPlayerProfile("' OR 1=1 --")).rejects.toMatchObject({
    status: 400,
  });
  await expect(h.store.getTeamProfile("not-an-id")).rejects.toMatchObject({
    status: 400,
  });
  await expect(h.store.getGameProfile("../../secret")).rejects.toMatchObject({
    status: 400,
  });
  await expect(
    h.store.searchPlayers({ query: "x", limit: 0 }),
  ).rejects.toMatchObject({ status: 400 });
  expect(h.factory).not.toHaveBeenCalled();
});
test("missing selected season remains absent and never falls back to a different year", async () => {
  const h = harness();
  expect(await h.store.getDataset(2024)).toBeNull();
  expect(h.calls.some(({ sql }) => sql.startsWith("SELECT payload"))).toBe(
    false,
  );
});
test("oversized public projection fails closed and rolls back the read transaction", async () => {
  const h = harness({ tooMany: true });
  await expect(h.store.getDataset(2025)).rejects.toMatchObject({
    code: "BACKEND_UNAVAILABLE",
    message: "The backend is unavailable. Please try again.",
  });
  expect(h.calls.at(-1)?.sql).toBe("ROLLBACK");
  expect(h.client.end).toHaveBeenCalledTimes(1);
});
