/// <reference types="vite/client" />
import { expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import type { RegisteredQuery } from "convex/server";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import * as football from "./football";
import { ask } from "./questions";
import { activeSeason, activeSeasons, seasonCatalog } from "./read";
import { emptyCounts, MAX_SEASONS } from "./native";
import { metricAvailability } from "./compact";
import { packStoredContent, nativeBytes } from "./content_codec";
import { buildSeason, type SeasonInput } from "./nflverse/model";
import { compactProjection } from "./nflverse/compact_projection";

const modules = import.meta.glob([
  "./**/*.ts",
  "./_generated/*.js",
  "!./**/*.test.ts",
]);
const makeTest = () =>
  convexTest({
    schema,
    modules,
    transactionLimits: { bytesRead: 8 * 1024 ** 2 },
  });
type Test = ReturnType<typeof makeTest>;
const playerId = "00-0000001";
const now = "2026-11-01T00:00:00Z";
const years = Array.from({ length: 107 }, (_, i) => 2026 - i);

function fixture(
  season: number,
  name = "Test Passer",
  yards = "200",
): SeasonInput {
  const roster = [
    {
      gsis_id: playerId,
      season: String(season),
      team: "KC",
      position: "QB",
      full_name: name,
      espn_id: "99",
    },
  ];
  return {
    season,
    retrievedAt: now,
    teams: [
      { team_abbr: "KC", team_name: "Kansas City Chiefs" },
      { team_abbr: "BUF", team_name: "Buffalo Bills" },
    ],
    players: roster,
    rosters: roster,
    schedules: [
      {
        game_id: `${season}_01_KC_BUF`,
        season: String(season),
        week: "1",
        game_type: "REG",
        away_team: "KC",
        home_team: "BUF",
        gameday: `${season}-09-08`,
        away_score: "0",
        home_score: "20",
        espn: String(season),
      },
    ],
    playerStats: [
      {
        player_id: playerId,
        season: String(season),
        season_type: "REG",
        week: "1",
        team: "KC",
        passing_yards: yards,
      },
    ],
    teamStats: [],
    sources: [
      {
        name: "nflverse",
        url: `https://example.org/${season}.parquet`,
        retrievedAt: now,
        rows: 1,
        license: "CC-BY-4.0",
      },
    ],
  };
}
async function seed(t: Test, source = fixture(2026)) {
  const projection = buildSeason(source);
  const plan = await compactProjection(projection, true);
  return t.run(async (ctx) => {
    const generation = await ctx.db.insert("footballGenerations", {
      season: source.season,
      state: "active",
      startedAt: now,
      finishedAt: now,
      error: null,
      metadata: plan.metadata,
      expected: null,
      counts: emptyCounts(),
      nextBatch: 0,
      availableMetrics: metricAvailability(plan.objects, source.season),
      sourceFingerprint: plan.fingerprint,
      root: plan.root,
      cursorSecret: "test-cursor-secret",
    });
    await ctx.db.insert("footballSeasons", {
      season: source.season,
      active: generation,
      pending: null,
    });
    for (const object of plan.objects) {
      const data = packStoredContent(object.data);
      await ctx.db.insert("footballContent", {
        season: source.season,
        generation,
        key: object.key,
        hash: object.hash,
        data,
        estimatedBytes: nativeBytes(data),
      });
    }
    return generation;
  });
}
async function backfillCatalog(t: Test) {
  // Realistic-size control receipts: the old eager hydration exceeds 8 MiB.
  // These unrelated seasons deliberately have no content; selected reads must
  // never visit it. Each fixture write is a separate bounded mock transaction.
  for (const season of years.slice(1)) {
    await t.run(async (ctx) => {
      const active = await ctx.db.insert("footballGenerations", {
        season,
        state: "active",
        startedAt: now,
        finishedAt: now,
        error: "receipt-padding".repeat(8192),
        metadata: { season, sources: [], coverage: [], updatedAt: now },
        expected: null,
        counts: emptyCounts(),
        nextBatch: 0,
        availableMetrics: [],
        sourceFingerprint: null,
        root: "unrelated-season-root",
      });
      await ctx.db.insert("footballSeasons", { season, active, pending: null });
    });
  }
}

// Exercise the actual registered handler against convex-test's indexed DB while
// observing generation gets. Public API calls below also validate the DTOs.
async function measured<Args extends Record<string, unknown>, Result>(
  t: Test,
  fn: RegisteredQuery<"public", Args, Result>,
  args: Args,
) {
  return t.query(async (ctx) => {
    const gets = vi.spyOn(ctx.db, "get");
    const handler = (
      fn as unknown as {
        _handler: (ctx: QueryCtx, args: Args) => Promise<Result>;
      }
    )._handler;
    const result = await handler(ctx, args);
    const generations = gets.mock.calls.map(([id]) => id);
    const metrics = await ctx.meta.getTransactionMetrics();
    gets.mockRestore();
    return { result, generations, bytesRead: metrics.bytesRead.used };
  });
}

test("107 seasons: season-specific public responses stay identical with one generation read", async () => {
  const t = makeTest();
  const generation = await seed(t);
  const args = { season: 2026, id: "KC" };
  const singleSeasonRead = await measured(t, football.team, args);
  const before = {
    team: await t.query(api.football.team, args),
    teams: await t.query(api.football.teams, { season: 2026 }),
    dataset: await t.query(api.football.dataset, { season: 2026 }),
    directory: await t.query(api.football.directory, {
      season: 2026,
      kind: "games",
    }),
    search: await t.query(api.football.search, {
      season: 2026,
      query: "Test Passer",
    }),
    game: await t.query(api.football.gameProfile, { id: "2026_01_KC_BUF" }),
    plays: await t.query(api.football.gamePlays, { id: "2026_01_KC_BUF" }),
  };
  expect(before.team).toMatchObject({ id: "12", abbreviation: "KC" });
  expect(before.search.players).toHaveLength(1);
  expect(before.game?.game.id).toBe("2026_01_KC_BUF");
  await backfillCatalog(t);
  const checks = [
    [await measured(t, football.team, args), before.team],
    [await measured(t, football.teams, { season: 2026 }), before.teams],
    [
      await measured(t, football.dataset, { season: 2026 }),
      { ...before.dataset, seasons: years },
    ],
    [
      await measured(t, football.dataset, {}),
      { ...before.dataset, seasons: years },
    ],
    [
      await measured(t, football.directory, { season: 2026, kind: "games" }),
      { ...before.directory, seasons: years },
    ],
    [
      await measured(t, football.directory, { kind: "games" }),
      { ...before.directory, seasons: years },
    ],
    [
      await measured(t, football.search, {
        season: 2026,
        query: "Test Passer",
      }),
      before.search,
    ],
    [
      await measured(t, football.search, { query: "Test Passer" }),
      before.search,
    ],
    [
      await measured(t, football.gameProfile, { id: "2026_01_KC_BUF" }),
      before.game,
    ],
    [
      await measured(t, football.gamePlays, { id: "2026_01_KC_BUF" }),
      before.plays,
    ],
  ] as const;
  for (const [read, expected] of checks) {
    expect(read.generations).toEqual([generation]);
    expect(read.bytesRead).toBeLessThan(1024 ** 2);
    expect(read.result).toEqual(expected);
  }
  // The exact indexed lookup does not even scan the other season pointers.
  expect(checks[0][0].bytesRead).toBe(singleSeasonRead.bytesRead);
  expect(await t.query(api.football.team, args)).toEqual(before.team);
  expect(await t.query(api.football.dataset, { season: 2026 })).toEqual({
    ...before.dataset,
    seasons: years,
  });
  expect(
    await t.query(api.football.directory, { season: 2026, kind: "games" }),
  ).toEqual({ ...before.directory, seasons: years });
  expect(await measured(t, football.seasons, {})).toMatchObject({
    result: years,
    generations: [],
  });
  // Keep the platform guard: prove this fixture would reject eager fanout.
  await expect(t.query(async (ctx) => activeSeasons(ctx))).rejects.toThrow(
    "Read too much data in a single function execution (limit: 8388608 bytes)",
  );
});

test("107 seasons: explicit, preferred and latest question hits load only their generation", async () => {
  const t = makeTest();
  const generation = await seed(t);
  const questions = [
    { question: "most passing yards in 2026" },
    { question: "Test Passer passing yards in 2026" },
    { question: "Test Passer passing yards", season: 2026 },
    { question: "most passing yards", season: 2026 },
    { question: "most passing yards" },
    { question: "Find Test Passer in 2026" },
    { question: "quarterbacks", season: 2026 },
    { question: "quarterbacks" },
  ];
  const before = await Promise.all(
    questions.map((args) => t.query(api.questions.ask, args)),
  );
  expect(before[0].rows[0].value).toBe(200);
  await backfillCatalog(t);
  for (const [i, args] of questions.entries()) {
    const read = await measured(t, ask, args);
    expect(read.generations).toEqual([generation]);
    expect(read.result).toEqual(before[i]);
    expect(await t.query(api.questions.ask, args)).toEqual(before[i]);
  }
});

test("latest selects newest published season, skips pending pointers, and explicit missing seasons stay missing", async () => {
  const t = makeTest();
  const generation = await seed(t, fixture(2025));
  await seed(t, fixture(2024));
  await t.run(async (ctx) => {
    await ctx.db.insert("footballSeasons", {
      season: 2026,
      active: null,
      pending: generation,
    });
  });
  expect(await t.query(api.football.seasons, {})).toEqual([2025, 2024]);
  for (const read of [
    await measured(t, football.dataset, {}),
    await measured(t, football.directory, { kind: "teams" }),
    await measured(t, football.search, { query: "Test Passer" }),
  ])
    expect(read.generations).toEqual([generation]);
  expect((await t.query(api.football.dataset, {}))?.season).toBe(2025);
  expect(
    (await t.query(api.football.directory, { kind: "teams" }))?.games,
  ).toEqual([]);
  expect(await t.query(api.football.dataset, { season: 2026 })).toBeNull();
  expect(
    await t.query(api.football.directory, { season: 2026, kind: "games" }),
  ).toBeNull();
  expect(
    await t.query(api.football.team, { id: "KC", season: 2026 }),
  ).toBeNull();
  expect(await t.query(api.football.teams, { season: 2026 })).toEqual([]);
  expect(
    await t.query(api.football.search, { query: "Test Passer", season: 1920 }),
  ).toEqual({ players: [], total: 0, hasMore: false });
  expect(
    (await measured(t, football.team, { id: "KC", season: 1920 })).generations,
  ).toEqual([]);
  await expect(
    t.query(api.football.dataset, { season: 1919 }),
  ).rejects.toThrow();
});

test("empty catalogs preserve empty and null public responses", async () => {
  const t = makeTest();
  expect(await t.query(api.football.seasons, {})).toEqual([]);
  expect(await t.query(api.football.dataset, {})).toBeNull();
  expect(await t.query(api.football.directory, { kind: "teams" })).toBeNull();
  expect(await t.query(api.football.search, { query: "Test Passer" })).toEqual({
    players: [],
    total: 0,
    hasMore: false,
  });
});

test("questions preserve preferred observation fallback, explicit-year scope and career history", async () => {
  const t = makeTest();
  const latest = await seed(t, fixture(2026, "Test Passer", ""));
  const previous = await seed(t, fixture(2025, "Test Passer", "250"));
  const fallback = await measured(t, ask, {
    question: "Test Passer passing yards",
    season: 2026,
  });
  expect(fallback.generations).toEqual([latest, previous]);
  expect(fallback.result).toMatchObject({
    season: 2025,
    rows: [{ value: 250 }],
  });
  expect(fallback.result.explanation).toContain("latest matching season, 2025");
  expect(fallback.result.sources.map((s) => s.url)).toEqual([
    "https://example.org/2025.parquet",
  ]);
  const explicit = await measured(t, ask, {
    question: "Test Passer passing yards in 2026",
  });
  expect(explicit.generations).toEqual([latest]);
  expect(explicit.result).toMatchObject({ season: 2026, rows: [] });
  const automatic = await measured(t, ask, { question: "most passing yards" });
  expect(automatic.generations).toEqual([latest, previous]);
  expect(automatic.result.season).toBe(2025);
  const career = await measured(t, ask, {
    question: "Test Passer career passing yards",
  });
  expect(career.generations).toEqual([latest, previous]);
  expect(career.result.rows[0].value).toBe(250);
  expect(career.result.sources).toHaveLength(2);
});

test("historical name and profile fallback, source aggregation and game aliases still span seasons", async () => {
  const t = makeTest();
  await seed(t, fixture(2025, "Retired Passer"));
  // The newer season has a different player, so named preference must fall back.
  const newer = fixture(2026, "Current Passer");
  newer.players[0].gsis_id = "00-0000002";
  newer.players[0].espn_id = "100";
  newer.playerStats[0].player_id = "00-0000002";
  await seed(t, newer);
  const historical = await t.query(api.questions.ask, {
    question: "Retired Passer passing yards",
    season: 2026,
  });
  expect(historical).toMatchObject({
    season: 2025,
    rows: [{ playerId, value: 200 }],
  });
  expect(
    (
      await t.query(api.questions.ask, {
        question: "Find Retired Passer in 2026",
      })
    ).matches,
  ).toEqual([]);
  expect(
    (await t.query(api.football.playerProfile, { id: "99", season: 2026 }))
      ?.seasonFallback,
  ).toEqual({ requested: 2026, selected: 2025 });
  const profile = await t.query(api.football.teamProfile, {
    id: "KC",
    season: 2024,
  });
  expect(profile?.seasons).toEqual([2026, 2025]);
  expect(profile?.seasonFallback).toEqual({ requested: 2024, selected: 2026 });
  expect((await t.query(api.football.sources, {})).sources).toHaveLength(2);
  expect(
    (await t.query(api.football.gameProfile, { id: "2025" }))?.game.id,
  ).toBe("2025_01_KC_BUF");
});

test.each([
  { state: "retired" as const },
  { metadata: null },
  { root: null },
  { season: 2025 },
] satisfies Partial<Doc<"footballGenerations">>[])(
  "selected generations still fail closed: %j",
  async (patch) => {
    const t = makeTest();
    const generation = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.patch(generation, patch);
    });
    await expect(
      t.query(api.football.team, { id: "KC", season: 2026 }),
    ).rejects.toThrow("UNSUPPORTED_ACTIVE_SNAPSHOT");
    await expect(t.query(async (ctx) => activeSeason(ctx))).rejects.toThrow(
      "UNSUPPORTED_ACTIVE_SNAPSHOT",
    );
  },
);

test("dangling selected pointers fail closed and catalog bounds remain enforced", async () => {
  const t = makeTest();
  const generation = await seed(t);
  await t.run(async (ctx) => {
    await ctx.db.delete(generation);
  });
  await expect(
    t.query(api.football.team, { id: "KC", season: 2026 }),
  ).rejects.toThrow("UNSUPPORTED_ACTIVE_SNAPSHOT");
  await t.run(async (ctx) => {
    for (let i = 0; i < MAX_SEASONS; i++)
      await ctx.db.insert("footballSeasons", {
        season: 1800 + i,
        active: null,
        pending: null,
      });
  });
  await expect(t.query(async (ctx) => seasonCatalog(ctx))).rejects.toThrow(
    "SEASON_LIMIT",
  );
});
