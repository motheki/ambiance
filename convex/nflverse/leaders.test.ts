/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { runRefresh } from "./refresh_runner";
import { nflSeason, DEFAULT_PLAYERS } from "../../__tests__/fixtures/nfl-season";
import { ranked } from "./leaders";

const modules = import.meta.glob([
  "/convex/**/*.ts",
  "/convex/_generated/*.js",
  "!/convex/**/*.test.ts",
  "!/convex/cfb/acquire.ts",
  "!/convex/cfb/ingest.ts",
]);
const makeTest = () => convexTest(schema, modules);
type Test = ReturnType<typeof makeTest>;
const PLAYERS = [
  ...DEFAULT_PLAYERS,
  // 2 games × 60 attempts clears the 100-attempt rate minimum.
  { id: "00-0000004", name: "Volume Passer", yards: 250, attempts: 60 },
  { id: "00-0000005", name: "Tied Passer", yards: 300, attempts: 30 },
];
async function publish(t: Test, season = 2025, players = PLAYERS) {
  const result = await runRefresh(
    { runMutation: t.mutation as never, runQuery: t.query as never },
    season,
    async () => nflSeason(season, players),
    { retention: { currentSeason: 2026, completedSeasons: 2 } },
  );
  return result.generation!;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

test("ranks are competition ranks", () => {
  const row = (value: number) => ({
    playerId: String(value),
    name: "",
    position: "QB",
    team: null,
    teamId: null,
    value,
    games: 1,
  });
  expect(ranked([row(9), row(7), row(7), row(5)], 4).map((r) => r.rank)).toEqual([1, 2, 2, 4]);
  expect(ranked([row(9), row(7), row(7)], 2)).toHaveLength(2);
});

describe("NFL leaders", () => {
  test("headline leaders rank totals and list only qualified rates", async () => {
    const t = makeTest();
    await publish(t);
    const live = (await t.query(api.football.leaders, { season: 2025 }))!;
    expect(live.seasonType).toBe("REG");
    const passing = live.categories.find((c) => c.key === "passingYards")!;
    expect(passing).toMatchObject({ label: "Passing yards", format: "int", minimum: null });
    expect(passing.rows.map((r) => [r.rank, r.name, r.value])).toEqual([
      [1, "Test Quarterback", 600],
      [1, "Tied Passer", 600],
      [3, "Volume Passer", 500],
      [4, "Other Quarterback", 400],
    ]);
    expect(passing.rows[0]).toMatchObject({ position: "QB", team: "KC", teamId: "12", games: 2 });
    const completion = live.categories.find((c) => c.key === "completionPercentage")!;
    expect(completion).toMatchObject({ format: "pct1", minimum: "100 attempts" });
    expect(completion.rows.map((r) => r.name)).toEqual(["Volume Passer"]);
    // Precomputed rows are identical to the live computation.
    const built = await t.action(internal.nflverse.derived.buildSeason, { season: 2025 });
    expect(built).toMatchObject({ outcome: "built" });
    expect(await t.query(api.football.leaders, { season: 2025 })).toEqual(live);
    const stored = await t.run((ctx) => ctx.db.query("footballLeaders").collect());
    expect(stored.map((s) => s.seasonType).sort()).toEqual([2, 3]);
    // Subsets, limits and postseason.
    const top = (await t.query(api.football.leaders, {
      season: 2025,
      keys: ["passingYards"],
      limit: 1,
    }))!;
    expect(top.categories).toHaveLength(1);
    expect(top.categories[0].rows).toHaveLength(1);
    const post = (await t.query(api.football.leaders, { season: 2025, seasonType: "POST" }))!;
    expect(post.categories.every((c) => c.rows.length === 0)).toBe(true);
    await expect(t.query(api.football.leaders, { keys: ["nope"] })).rejects.toThrow();
    await expect(t.query(api.football.leaders, { limit: 26 })).rejects.toThrow();
    expect(await t.query(api.football.leaders, { season: 2001 })).toBeNull();
  });

  test("stored leaders of a replaced snapshot are ignored and cannot be written", async () => {
    const t = makeTest();
    const first = await publish(t);
    await t.action(internal.nflverse.derived.buildSeason, { season: 2025 });
    await publish(t, 2025, PLAYERS.slice(0, 2));
    const leaders = (await t.query(api.football.leaders, { season: 2025 }))!;
    expect(leaders.categories[0].rows.map((r) => r.name)).toEqual([
      "Test Quarterback",
      "Other Quarterback",
    ]);
    const written = await t.mutation(internal.nflverse.derived.storeLeaders, {
      season: 2025,
      generation: first,
      tables: [],
    });
    expect(written).toBe(false);
    expect(await t.action(internal.nflverse.derived.buildSeason, { season: 1990 })).toMatchObject({
      outcome: "missing",
    });
  });

  test("the snapshot shows the latest week and the top three", async () => {
    const t = makeTest();
    await publish(t, 2024);
    await publish(t, 2025);
    const snapshot = (await t.query(api.football.snapshot, {}))!;
    expect(snapshot).toMatchObject({ season: 2025, seasonType: "REG", week: 2 });
    expect(snapshot.games).toHaveLength(1);
    expect(snapshot.games[0]).toMatchObject({
      id: "2025_02_KC_BUF",
      awayScore: 17,
      homeScore: 20,
      away: { abbreviation: "KC", name: "Kansas City Chiefs" },
      home: { abbreviation: "BUF" },
    });
    expect(snapshot.leaders.map((l) => l.key)).toEqual([
      "passingYards",
      "rushingYards",
      "receivingYards",
      "sacks",
    ]);
    expect(snapshot.leaders[0].rows).toHaveLength(3);
  });
});
