import { expect, test } from "bun:test";
import {
  normalizePlayerSearch,
  playerSearchPlan,
} from "../../src/lib/football/queries";
import { parseNflImportArgs } from "../../scripts/import-nfl";
import { createNflStore } from "../../src/lib/nfl-store";
import type { SqlClient } from "../../src/lib/motherduck";
test("bounded literal search uses bind values, no LIKE wildcard expansion or SQL injection", () => {
  const n = normalizePlayerSearch({
    query: " %_' OR 1=1 -- ",
    season: 2025,
    limit: 50,
    offset: 4000,
  });
  const plan = playerSearchPlan(n, 2025);
  expect(plan.pageSql).not.toContain("OR 1=1");
  expect(plan.pageSql).toContain("contains(name_key,$2)");
  expect(plan.pageParams.at(-2)).toBe(50);
  expect(normalizePlayerSearch({ query: "  JOSÉ  " }).query).toBe("jose");
  for (const input of [
    { query: "a", limit: 51 },
    { query: "a", offset: 4001 },
    { query: "a", offset: -1 },
    { query: "a", season: 1919 },
    { query: "a", team: "21 OR 1=1" },
    { query: "x".repeat(129) },
  ])
    expect(() => normalizePlayerSearch(input)).toThrow();
});
test("CLI defaults offline, requires explicit apply confirmation, bounds batches", () => {
  expect(parseNflImportArgs([]).apply).toBe(false);
  expect(
    parseNflImportArgs(["--from", "1922", "--to", "2026", "--resume"]).resume,
  ).toBe(true);
  for (const args of [
    ["--apply"],
    ["--apply", "--confirm-database", "wrong"],
    ["--apply", "--dry-run", "--confirm-database", "my_db"],
    ["--max-games", "51"],
    ["--from", "2026", "--to", "1922"],
    ["--season-types", "2,2"],
  ])
    expect(() => parseNflImportArgs(args)).toThrow();
});
test("directory name matching ignores punctuation while ranking exact matches and production first", () => {
  const plan = playerSearchPlan(
    normalizePlayerSearch({ query: "AJ Brown" }),
    2026,
  );
  expect(plan.pageParams[1]).toBe("aj brown");
  expect(plan.pageSql).toContain("regexp_replace(name_key");
  expect(plan.pageSql).toContain("starts_with(");
  expect(plan.pageSql).toContain("greatest(");
  expect(plan.pageSql).toContain("passingYards");
  expect(plan.pageSql).toContain("DESC NULLS LAST,name_key,id");
  expect(plan.countSql).not.toContain("AJ Brown");
});
test("serving empty warehouse is read-only and never acquires sources", async () => {
  const statements: string[] = [];
  const client: SqlClient = {
    connect: async () => {},
    end: async () => {},
    query: async (sql) => {
      statements.push(sql);
      return { rows: [{ count: 0 }] };
    },
  };
  const store = createNflStore({
    environment: {
      AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
      AMBIANCE_MOTHERDUCK_DATABASE: "my_db",
      AMBIANCE_MOTHERDUCK_TOKEN: "test",
    },
    clientFactory: () => client,
  });
  expect(await store.getDataset()).toBeNull();
  expect(await store.getAvailableSeasons()).toEqual([]);
  expect(await store.searchPlayers({ query: "" })).toEqual({
    players: [],
    total: 0,
    hasMore: false,
  });
  expect(
    statements.every(
      (s) =>
        s.startsWith("SELECT") || s === "BEGIN TRANSACTION" || s === "COMMIT",
    ),
  ).toBe(true);
});
