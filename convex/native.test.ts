/// <reference types="vite/client" />
import { expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import { buildSeason, type SeasonInput, type SourceRow } from "./nflverse/model";
import { documents } from "./nflverse/documents";
import { BATCH_ROWS, MAX_ROWS, emptyCounts, type NativeRow } from "./native";
import type { Id } from "./_generated/dataModel";
import { runRefresh, REFRESH_BUDGET_MS } from "./nflverse/refresh-runner";
const modules = import.meta.glob(["./**/*.ts", "./_generated/*.js", "!./**/*.test.ts"]);
const A = "00-0000001",
  B = "00-0000002",
  C = "00-0000003";
const now = "2026-11-01T00:00:00Z";
function input(year = 2024, extra: Partial<SeasonInput> = {}): SeasonInput {
  const roster = [A, B, C].map((id, i) => ({
    gsis_id: id,
    season: String(year),
    team: "KC",
    position: "QB",
    full_name: ["Test Quarterback", "Other Quarterback", "Unobserved Player"][i],
    ...(i === 0 ? { espn_id: "99" } : {}),
  }));
  const schedules = [1, 2].map((week) => ({
    game_id: `${year}_0${week}_KC_BUF`,
    season: String(year),
    week: String(week),
    game_type: "REG",
    away_team: "KC",
    home_team: "BUF",
    gameday: `${year}-09-${week === 1 ? "08" : "15"}`,
    away_score: "0",
    home_score: "20",
    espn: String(400000000 + year * 100 + week),
  }));
  return {
    season: year,
    retrievedAt: now,
    teams: [
      { team_abbr: "KC", team_name: "Kansas City Chiefs" },
      { team_abbr: "BUF", team_name: "Buffalo Bills" },
    ],
    players: roster,
    rosters: roster,
    schedules,
    playerStats: [A, B].flatMap((id) =>
      schedules.map((g) => ({
        player_id: id,
        season: String(year),
        season_type: "REG",
        week: g.week,
        game_id: g.game_id,
        team: "KC",
        position: "QB",
        passing_yards: "200",
        completions: "10",
        attempts: "20",
        passing_interceptions: "0",
      })),
    ),
    teamStats: [],
    sources: [
      {
        name: "nflverse",
        url: `https://example.org/${year}.parquet`,
        retrievedAt: now,
        rows: 4,
        license: "CC-BY-4.0",
      },
    ],
    ...extra,
  };
}
function inputWithSentinels(): SeasonInput {
  const source = input();
  const sentinel: SourceRow = {
    season: "2024",
    season_type: "REG",
    week: "1",
    game_id: "2024_01_KC_BUF",
    team: "KC",
    player_id: "0",
    passing_yards: "50000",
    def_tackles_solo: "1",
    def_sacks: "1",
    def_qb_hits: "0",
    def_tds: "",
  };
  source.playerStats.push(sentinel, { ...sentinel });
  source.teamStats = [{ ...sentinel, passing_yards: "444", def_sacks: "7" }];
  return source;
}
const makeTest = () => convexTest(schema, modules);
type Test = ReturnType<typeof makeTest>;
function testContext(t: Test): Parameters<typeof runRefresh>[0] {
  // convex-test also accepts callback mutations; this runner uses generated refs only.
  return {
    runMutation: t.mutation as Parameters<typeof runRefresh>[0]["runMutation"],
  };
}
async function stage(t: Test, source = input(), token?: Id<"footballGenerations">) {
  const generation =
    token ??
    (await t.mutation(internal.nflverse.storage.begin, {
      season: source.season,
    }));
  const p = buildSeason(source),
    rows = [...documents(p)],
    expected = emptyCounts();
  rows.forEach((r) => expected[r.kind]++);
  await t.mutation(internal.nflverse.storage.plan, {
    generation,
    expected,
    metadata: p.season,
    sourceFingerprint: "a".repeat(64),
    availableMetrics: [
      ...new Set(Object.keys(p.statistics).map((k) => k.split("/").slice(1, 3).join("/"))),
    ],
  });
  for (let start = 0, batch = 0; start < rows.length; start += 50, batch++)
    await t.mutation(internal.nflverse.storage.put, {
      generation,
      batch,
      rows: rows.slice(start, start + 50),
    });
  return { generation, rows, p };
}
async function publish(t: Test, source = input()) {
  const result = await stage(t, source);
  await t.mutation(internal.nflverse.storage.activate, {
    generation: result.generation,
  });
  return result;
}

test("sentinel metrics are retained privately, counted, and absent from every public player/team view", async () => {
  const t = makeTest();
  const source = inputWithSentinels();
  const baseline = { ...source, playerStats: source.playerStats.slice(0, -2) };
  await publish(t, baseline);
  const publicViews = async () =>
    Promise.all([
      t.query(api.football.dataset, { season: 2024 }),
      t.query(api.football.search, { query: "", season: 2024 }),
      t.query(api.football.playerProfile, { id: A }),
      t.query(api.football.teamProfile, { id: "KC" }),
      t.query(api.football.gameProfile, { id: "2024_01_KC_BUF" }),
      t.query(api.questions.ask, { question: "most passing yards in 2024" }),
    ]);
  const before = await publicViews();
  const result = await runRefresh(testContext(t), 2024, async () => source);
  expect(result.counts.unattributed).toBe(2);
  expect(await publicViews()).toEqual(before);
  expect(await t.query(api.football.playerProfile, { id: "0" })).toBeNull();
  const status = await t.query(internal.nflverse.storage.status, {
    season: 2024,
  });
  expect(status.latest?.counts.unattributed).toBe(2);
  expect(status.latest?.expected?.unattributed).toBe(2);
  expect(status.latest?.metadata?.unattributedPlayerStats).toBe(2);
  const stored = await t.run((ctx) =>
    ctx.db
      .query("footballUnattributedPlayerStats")
      .withIndex("by_generation_and_gameId_and_teamId", (q) =>
        q.eq("generation", result.generation).eq("gameId", "2024_01_KC_BUF").eq("teamId", "12"),
      )
      .take(3),
  );
  expect(stored).toHaveLength(2);
  expect(stored.map((r) => r.sourceRowOrdinal)).toEqual([4, 5]);
  expect(stored.map((r) => r.key)).toEqual(["4", "5"]);
  expect(stored[0].sourcePlayerId).toBe("0");
  expect(stored[0].metrics.map((m) => [m.key, m.value])).toEqual([
    ["passingYards", 50000],
    ["soloTackles", 1],
    ["sacks", 1],
    ["QBHits", 0],
    ["defensiveTouchdowns", null],
  ]);
  await expect(
    t.mutation(internal.nflverse.storage.cleanup, {
      generation: result.generation,
    }),
  ).rejects.toThrow("CANNOT_CLEAN_ACTIVE_GENERATION");
  await publish(t, baseline);
  while (
    !(await t.mutation(internal.nflverse.storage.cleanup, {
      generation: result.generation,
    }))
  ) {
    /* bounded continuation */
  }
  expect(
    await t.run((ctx) =>
      ctx.db
        .query("footballUnattributedPlayerStats")
        .withIndex("by_generation_and_key", (q) => q.eq("generation", result.generation))
        .take(1),
    ),
  ).toEqual([]);
});

test("private observations require exact counts, stable ordinals, valid game/team linkage, and idempotent batches", async () => {
  const t = makeTest(),
    source = inputWithSentinels(),
    p = buildSeason(source);
  const generation = await t.mutation(internal.nflverse.storage.begin, {
    season: 2024,
  });
  const rows = [...documents(p)],
    expected = emptyCounts();
  rows.forEach((r) => expected[r.kind]++);
  const plan = {
    generation,
    expected,
    metadata: p.season,
    sourceFingerprint: "a".repeat(64),
    availableMetrics: [],
  };
  await expect(
    t.mutation(internal.nflverse.storage.plan, {
      ...plan,
      metadata: { ...p.season, unattributedPlayerStats: 1 },
    }),
  ).rejects.toThrow("INVALID_GENERATION_PLAN");
  await t.mutation(internal.nflverse.storage.plan, plan);
  const privateRows = rows.filter((r) => r.kind === "unattributed");
  await t.mutation(internal.nflverse.storage.put, {
    generation,
    batch: 0,
    rows: rows.filter((r) => r.kind !== "unattributed"),
  });
  await expect(t.mutation(internal.nflverse.storage.activate, { generation })).rejects.toThrow(
    "INCOMPLETE_GENERATION",
  );
  for (const change of [
    { sourceRowOrdinal: -1 },
    { sourceRowOrdinal: 1.5 },
    { gameId: "2023_01_KC_BUF" },
    { teamId: "1" },
  ]) {
    await expect(
      t.mutation(internal.nflverse.storage.put, {
        generation,
        batch: 1,
        rows: [{ kind: "unattributed", data: { ...privateRows[0].data, ...change } }],
      }),
    ).rejects.toThrow("INVALID_UNATTRIBUTED_ROW");
  }
  const batch = { generation, batch: 1, rows: privateRows };
  expect(await t.mutation(internal.nflverse.storage.put, batch)).toBe(2);
  expect(await t.mutation(internal.nflverse.storage.put, batch)).toBe(2);
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      ...batch,
      rows: [privateRows[0]],
    }),
  ).rejects.toThrow("BATCH_CHANGED");
  await expect(t.mutation(internal.nflverse.storage.put, { ...batch, batch: 2 })).rejects.toThrow(
    "DUPLICATE_NATIVE_ROW",
  );
  await t.mutation(internal.nflverse.storage.activate, { generation });
});

test("generation documents without the new optional counts remain readable and activatable", async () => {
  const t = makeTest(),
    { generation } = await stage(t);
  await t.run(async (ctx) => {
    const run = (await ctx.db.get(generation))!;
    const counts = { ...run.counts },
      expected = { ...run.expected! },
      metadata = { ...run.metadata! };
    delete counts.unattributed;
    delete expected.unattributed;
    delete metadata.unattributedPlayerStats;
    await ctx.db.patch(generation, { counts, expected, metadata });
  });
  await t.mutation(internal.nflverse.storage.activate, { generation });
  expect((await t.query(api.football.dataset, { season: 2024 }))?.players).toHaveLength(3);
  expect(
    (await t.query(internal.nflverse.storage.status, { season: 2024 })).latest?.counts.unattributed,
  ).toBeUndefined();
});

test("malformed real-player or team rows still fail closed before any private or public writes", async () => {
  const t = makeTest(),
    old = await publish(t);
  for (const kind of ["playerStats", "teamStats"] as const) {
    const source = inputWithSentinels();
    // Mirrors 1999's missing-team source shape, not an anonymous sentinel.
    source[kind].push({
      season: "2024",
      season_type: "REG",
      week: "1",
      game_id: "2024_01_KC_BUF",
      player_id: A,
      team: "",
      opponent_team: "",
      attempts: "1",
      carries: "2",
      rushing_yards: "-2",
    });
    await expect(runRefresh(testContext(t), 2024, async () => source)).rejects.toThrow(
      "Missing or invalid team",
    );
    const status = await t.query(internal.nflverse.storage.status, {
      season: 2024,
    });
    expect(status.active).toBe(old.generation);
    expect(status.latest?.state).toBe("failed");
    expect(status.latest?.counts).toEqual(emptyCounts());
    expect(status.latest?.expected).toBeNull();
    expect(
      await t.run((ctx) =>
        ctx.db
          .query("footballUnattributedPlayerStats")
          .withIndex("by_generation_and_key", (q) => q.eq("generation", status.latest!._id))
          .take(1),
      ),
    ).toEqual([]);
  }
});

test("historical observation-local rosters remain browsable without cross-season name linking", async () => {
  const t = makeTest();
  const locals = ["roster-" + "a".repeat(20), "roster-" + "b".repeat(20)];
  const later = "roster-" + "c".repeat(20);
  for (const [season, ids] of [
    [1920, locals],
    [1921, [later]],
  ] as const) {
    await runRefresh(testContext(t), season, async () =>
      input(season, {
        players: [],
        schedules: [],
        playerStats: [],
        rosters: ids.map((source_record_id) => ({
          season: String(season),
          team: "KC",
          full_name: "Same Name",
          source_record_id,
        })),
      }),
    );
  }
  const dataset = await t.query(api.football.dataset, { season: 1920 });
  expect(dataset?.players.map((p) => p.id)).toEqual(locals);
  const search = await t.query(api.football.search, {
    query: "Same Name",
    season: 1920,
  });
  expect(search.total).toBe(2);
  for (const id of locals) {
    const profile = await t.query(api.football.playerProfile, { id });
    expect(profile?.seasons).toEqual([1920]);
    expect(profile?.player).toMatchObject({
      id,
      games: null,
      passingYards: null,
    });
    expect(profile?.games).toEqual([]);
    expect(profile?.careerMetrics).toEqual([]);
  }
  expect((await t.query(api.football.playerProfile, { id: later }))?.seasons).toEqual([1921]);
});

test("empty and incomplete generations are invisible; publication requires exact counts", async () => {
  const t = convexTest(schema, modules);
  const generation = await t.mutation(internal.nflverse.storage.begin, {
    season: 2024,
  });
  expect(await t.query(api.football.seasons, {})).toEqual([]);
  expect(await t.query(api.football.dataset, {})).toBeNull();
  await expect(t.mutation(internal.nflverse.storage.activate, { generation })).rejects.toThrow(
    "INCOMPLETE_GENERATION",
  );
  const { generation: complete } = await stage(t);
  expect(await t.query(api.football.seasons, {})).toEqual([]);
  await t.mutation(internal.nflverse.storage.activate, {
    generation: complete,
  });
  expect(await t.query(api.football.seasons, {})).toEqual([2024]);
});
test("bounded batches are idempotent and reject changes, duplicates and gaps", async () => {
  const t = convexTest(schema, modules),
    { generation, rows } = await stage(t);
  const first = { generation, batch: 0, rows: rows.slice(0, 50) };
  expect(await t.mutation(internal.nflverse.storage.put, first)).toBe(first.rows.length);
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      ...first,
      rows: [...first.rows].reverse(),
    }),
  ).rejects.toThrow("BATCH_CHANGED");
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      generation,
      batch: 999,
      rows: rows.slice(0, 1),
    }),
  ).rejects.toThrow("BATCH_OUT_OF_ORDER");
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      generation,
      batch: Math.ceil(rows.length / 50),
      rows: rows.slice(0, 1),
    }),
  ).rejects.toThrow("DUPLICATE_NATIVE_ROW");
  await t.mutation(internal.nflverse.storage.activate, { generation });
  await expect(t.mutation(internal.nflverse.storage.put, first)).rejects.toThrow(
    "GENERATION_NOT_WRITABLE",
  );
  await expect(t.mutation(internal.nflverse.storage.cleanup, { generation })).rejects.toThrow(
    "CANNOT_CLEAN_ACTIVE_GENERATION",
  );
});
test("a failed refresh preserves active data and every other season", async () => {
  const t = convexTest(schema, modules),
    old = await publish(t);
  await publish(t, input(2023));
  const replacement = await stage(t, input(2024, { playerStats: [] }));
  expect((await t.query(api.football.dataset, { season: 2024 }))?.players[0].passingYards).toBe(
    400,
  );
  await t.mutation(internal.nflverse.storage.fail, {
    generation: replacement.generation,
    error: "upstream unavailable",
  });
  expect((await t.query(internal.nflverse.storage.status, { season: 2024 })).active).toBe(
    old.generation,
  );
  expect(await t.query(api.football.seasons, {})).toEqual([2024, 2023]);
  await expect(
    t.mutation(internal.nflverse.storage.activate, {
      generation: replacement.generation,
    }),
  ).rejects.toThrow("GENERATION_NOT_WRITABLE");
});
test("latest request fences older writers; successful replacement does not double count history", async () => {
  const t = convexTest(schema, modules);
  await publish(t);
  await publish(t, input(2023));
  const older = await stage(t),
    newer = await stage(
      t,
      input(2024, {
        playerStats: input().playerStats.map((r) => ({
          ...r,
          passing_yards: "100",
        })),
      }),
    );
  await expect(
    t.mutation(internal.nflverse.storage.activate, {
      generation: older.generation,
    }),
  ).rejects.toThrow("GENERATION_NOT_WRITABLE");
  await t.mutation(internal.nflverse.storage.activate, {
    generation: newer.generation,
  });
  const profile = await t.query(api.football.playerProfile, { id: A });
  expect(profile?.seasonStats.map((p) => p.passingYards)).toEqual([200, 400]);
  expect(profile?.careerMetrics.find((m) => m.key === "passingYards")?.value).toBe(600);
  expect(await t.query(api.football.seasons, {})).toEqual([2024, 2023]);
});
test("aliases, native game IDs, historical fallback, nulls, zeros and source receipts", async () => {
  const t = convexTest(schema, modules);
  await publish(t);
  const p = await t.query(api.football.playerProfile, {
    id: "99",
    season: 2025,
  });
  expect(p?.player).toMatchObject({
    id: A,
    interceptions: 0,
    rushingYards: null,
    passingYards: 400,
  });
  expect(p?.seasonFallback).toEqual({ requested: 2025, selected: 2024 });
  expect(p?.games).toHaveLength(2);
  expect(p?.gameStats).toHaveLength(2);
  expect(p?.sources[0].url).toContain(".parquet");
  const search = await t.query(api.football.search, {
    query: "quarterback",
    season: 2024,
    limit: 1,
  });
  expect(search.total).toBe(2);
  expect(search.hasMore).toBe(true);
  expect(await t.query(api.football.dataset, { season: 1920 })).toBeNull();
  const game = await t.query(api.football.gameProfile, {
    id: String(400000000 + 2024 * 100 + 1),
  });
  expect(game?.game.id).toBe("2024_01_KC_BUF");
  expect(game?.playerStats).toHaveLength(2);
  expect(
    (await t.query(api.football.teamProfile, { id: "KC", season: 2025 }))?.seasonFallback,
  ).toEqual({ requested: 2025, selected: 2024 });
});
test("aliases ambiguous across active seasons fail closed", async () => {
  const t = convexTest(schema, modules);
  await publish(t);
  const other = input(2023);
  other.players = other.players.map((p) => ({
    ...p,
    espn_id: p.gsis_id === B ? "99" : "",
  }));
  other.rosters = other.players;
  await publish(t, other);
  expect(await t.query(api.football.playerProfile, { id: "99" })).toBeNull();
  expect((await t.query(api.football.playerProfile, { id: A }))?.seasons).toEqual([2024, 2023]);
});
test("question rankings preserve ties, null exclusion and recorded-appearance denominators", async () => {
  const t = convexTest(schema, modules);
  await publish(t);
  const totals = await t.query(api.questions.ask, {
    question: "most passing yards in 2024",
  });
  expect(totals.rows.map((r) => [r.rank, r.value])).toEqual([
    [1, 400],
    [1, 400],
  ]);
  const rates = await t.query(api.questions.ask, {
    question: "most passing yards per game in 2024",
  });
  expect(rates.rows.map((r) => r.value)).toEqual([200, 200]);
  const partial = input();
  partial.playerStats = partial.playerStats.map((r, i) => ({
    ...r,
    passing_yards: i === 1 ? "" : "200",
  }));
  await publish(t, partial);
  const named = await t.query(api.questions.ask, {
    question: "Test Quarterback passing yards per game in 2024",
  });
  expect(named.rows[0].value).toBe(100);
});
test("REG and POST remain separate in both observations and career aggregates", async () => {
  const t = convexTest(schema, modules),
    source = input();
  source.schedules.push({
    ...source.schedules[0],
    game_id: "2024_19_KC_BUF",
    week: "19",
    game_type: "POST",
    espn: "9999",
  });
  source.playerStats.push({
    ...source.playerStats[0],
    game_id: "2024_19_KC_BUF",
    week: "19",
    season_type: "POST",
    passing_yards: "999",
  });
  await publish(t, source);
  expect((await t.query(api.football.playerProfile, { id: A }))?.player.passingYards).toBe(400);
  expect(
    (
      await t.query(api.questions.ask, {
        question: "Test Quarterback postseason passing yards in 2024",
      })
    ).rows[0].value,
  ).toBe(999);
  expect(
    (
      await t.query(api.questions.ask, {
        question: "Test Quarterback career passing yards",
      })
    ).rows[0].value,
  ).toBe(400);
});
test("career rates use aligned summed inputs, not summed or averaged season rates", async () => {
  const t = convexTest(schema, modules);
  for (const year of [2023, 2024]) {
    const source = input(year);
    source.schedules = source.schedules.slice(0, 1);
    source.playerStats = [
      {
        ...source.playerStats[0],
        completions: year === 2023 ? "10" : "90",
        attempts: year === 2023 ? "20" : "100",
      },
    ];
    await publish(t, source);
  }
  const result = await t.query(api.questions.ask, {
    question: "Test Quarterback career completion percentage",
  });
  expect(result.rows[0].value).toBeCloseTo((100 / 120) * 100);
  const incomplete = input(2022);
  incomplete.schedules = incomplete.schedules.slice(0, 1);
  incomplete.playerStats = [{ ...incomplete.playerStats[0], completions: "", attempts: "10" }];
  await publish(t, incomplete);
  expect(
    (
      await t.query(api.questions.ask, {
        question: "Test Quarterback career completion percentage",
      })
    ).rows,
  ).toEqual([]);
  await expect(
    t.query(api.questions.ask, { question: "most career passing yards" }),
  ).rejects.toThrow("QUERY_TOO_BROAD");
});
test("career per-game totals include appearances from seasons without that observation", async () => {
  const t = makeTest();
  await publish(t);
  const missing = input(2023);
  missing.playerStats = missing.playerStats.map((r) => ({
    ...r,
    passing_yards: "",
  }));
  await publish(t, missing);
  const result = await t.query(api.questions.ask, {
    question: "Test Quarterback career passing yards per game",
  });
  expect(result.rows[0].value).toBe(100);
  expect(result.sources.map((s) => s.url).sort()).toEqual([
    "https://example.org/2023.parquet",
    "https://example.org/2024.parquet",
  ]);
});
test("career denominator overflow is rejected instead of fabricating zero", async () => {
  const t = makeTest();
  for (const year of [2023, 2024]) {
    const source = input(year);
    source.schedules = source.schedules.slice(0, 1);
    source.playerStats = [{ ...source.playerStats[0], completions: "1", attempts: "1e308" }];
    await publish(t, source);
  }
  await expect(
    t.query(api.questions.ask, {
      question: "Test Quarterback career completion percentage",
    }),
  ).rejects.toThrow("NONFINITE_CAREER_STATISTIC");
});
test("older source receipts cannot replace fresher active data", async () => {
  const t = makeTest(),
    old = await publish(t);
  await expect(
    runRefresh(testContext(t), 2024, async () =>
      input(2024, { retrievedAt: "2025-01-01T00:00:00Z" }),
    ),
  ).rejects.toThrow("STALE_SOURCE");
  expect((await t.query(internal.nflverse.storage.status, { season: 2024 })).active).toBe(
    old.generation,
  );
});

test("team production includes only the traded player's team appearances", async () => {
  const t = convexTest(schema, modules),
    source = input();
  source.rosters.push({ ...source.rosters[0], team: "BUF" });
  source.playerStats = source.playerStats.map((r, i) =>
    i === 1 ? { ...r, team: "BUF", passing_yards: "50" } : r,
  );
  await publish(t, source);
  const kc = await t.query(api.football.teamProfile, { id: "KC" });
  const buf = await t.query(api.football.teamProfile, { id: "BUF" });
  expect(kc?.players.find((p) => p.id === A)?.passingYards).toBe(200);
  expect(buf?.players.find((p) => p.id === A)?.passingYards).toBe(50);
  const stats = await t.query(api.questions.ask, {
    question: "Chiefs passing yards in 2024",
  });
  expect(stats.rows.find((r) => r.playerId === A)?.value).toBe(200);
  const named = await t.query(api.questions.ask, {
    question: "Test Quarterback passing yards for the Chiefs in 2024",
  });
  expect(named.rows).toMatchObject([{ playerId: A, value: 200 }]);
});
async function surnameFixture(currentNoise = false) {
  const t = convexTest(schema, modules),
    source = input();
  source.players = source.players.slice(0, 1).map((p) => ({ ...p, full_name: "Zach Smith" }));
  source.rosters = source.players;
  source.playerStats = source.playerStats.filter((r) => r.player_id === A);
  const noise: SourceRow[] = Array.from({ length: 60 }, (_, i) => ({
    gsis_id: `00-${String(100 + i).padStart(7, "0")}`,
    season: currentNoise ? "2024" : "1980",
    team: "NYJ",
    position: "WR",
    full_name: `Aaron ${i} Smith`,
  }));
  if (currentNoise) {
    source.players = [...source.players, ...noise];
    source.rosters = source.players;
  } else await publish(t, input(1980, { players: noise, rosters: noise, playerStats: [] }));
  await publish(t, source);
  return t;
}
test("season, team and position scope precede historical surname result limits", async () => {
  const t = await surnameFixture();
  for (const question of [
    "Find Smith in 2024",
    "Find Smith for the Chiefs",
    "Find quarterback Smith",
  ])
    expect(
      (await t.query(api.questions.ask, { question })).matches?.map((p) => p.playerId),
    ).toEqual([A]);
});
test("passing disambiguation precedes common-surname limits and preserves UI fallback", async () => {
  const t = await surnameFixture(true);
  for (const args of [
    { question: "Smith passing yards in 2024" },
    { question: "Smith passing yards", season: 2024 },
    { question: "Zach Smith passing yards", season: 2025 },
  ]) {
    const result = await t.query(api.questions.ask, args);
    expect(result.season).toBe(2024);
    expect(result.rows).toMatchObject([{ playerId: A, value: 400 }]);
  }
});
test("production refresh path fetches once, writes native batches and activates only at the end", async () => {
  const t = makeTest();
  let calls = 0;
  const result = await runRefresh(testContext(t), 2024, async (season) => {
    calls++;
    expect(season).toBe(2024);
    expect(await t.query(api.football.seasons, {})).toEqual([]);
    return input();
  });
  expect(calls).toBe(1);
  expect(result.counts.players).toBe(3);
  expect((await t.query(internal.nflverse.storage.status, { season: 2024 })).latest).toMatchObject({
    state: "active",
    sourceFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect((await t.query(api.football.dataset, {}))?.players).toHaveLength(3);
});
test("native refresh accepts a full bounded 400-document batch", async () => {
  const t = makeTest(),
    source = input();
  source.rosters.push(
    ...Array.from({ length: 200 }, (_, i) => ({
      season: "2024",
      team: "KC",
      gsis_id: `00-${String(1000 + i).padStart(7, "0")}`,
      full_name: `Roster-only player ${i}`,
      position: "QB",
    })),
  );
  let largest = 0;
  const context: Parameters<typeof runRefresh>[0] = {
    runMutation: async (ref, args) => {
      if ("rows" in args && Array.isArray(args.rows)) largest = Math.max(largest, args.rows.length);
      return testContext(t).runMutation(ref, args);
    },
  };
  const result = await runRefresh(context, 2024, async () => source);
  expect(result.counts.players).toBe(203);
  expect(largest).toBe(BATCH_ROWS);
  expect((await t.query(api.football.dataset, {}))?.players).toHaveLength(203);
});
test.each(["rows", "bytes"])(
  "retired generation cleanup is bounded by %s and cannot touch the replacement",
  async (bound) => {
    const t = makeTest(),
      source = input();
    const count = bound === "rows" ? BATCH_ROWS + 10 : 30;
    source.rosters.push(
      ...Array.from({ length: count }, (_, i) => ({
        season: "2024",
        team: "KC",
        gsis_id: `00-${String(1000 + i).padStart(7, "0")}`,
        full_name: `Roster-only ${i}`,
        position: "QB",
        ...(bound === "bytes" ? { college: "é".repeat(15_000) } : {}),
      })),
    );
    const retired = await runRefresh(testContext(t), 2024, async () => source);
    const replacement = await publish(t);
    const before = await t.run((ctx) =>
      ctx.db
        .query("footballPlayers")
        .withIndex("by_generation_and_key", (q) => q.eq("generation", retired.generation))
        .take(4001),
    );
    await t.mutation(internal.nflverse.storage.cleanup, {
      generation: retired.generation,
    });
    const after = await t.run((ctx) =>
      ctx.db
        .query("footballPlayers")
        .withIndex("by_generation_and_key", (q) => q.eq("generation", retired.generation))
        .take(4001),
    );
    const remaining = new Set(after.map((r) => r._id));
    const deleted = before.filter((r) => !remaining.has(r._id));
    expect(deleted.length).toBeGreaterThan(0);
    expect(deleted.length).toBeLessThanOrEqual(BATCH_ROWS);
    expect(after.length).toBeGreaterThan(0);
    const { bytes, BATCH_BYTES } = await import("./native");
    expect(deleted.reduce((total, row) => total + bytes(row), 0)).toBeLessThanOrEqual(BATCH_BYTES);
    if (bound === "rows") expect(deleted).toHaveLength(BATCH_ROWS);
    expect((await t.query(internal.nflverse.storage.status, { season: 2024 })).active).toBe(
      replacement.generation,
    );
    expect((await t.query(api.football.dataset, {}))?.players).toHaveLength(3);
  },
);

test("refresh owns only a shallow source copy and keeps stable source fingerprints", async () => {
  const t = makeTest(),
    source = input();
  const snapshot = structuredClone(source);
  await runRefresh(testContext(t), 2024, async () => source);
  const first = await t.query(internal.nflverse.storage.status, {
    season: 2024,
  });
  expect(source).toEqual(snapshot);
  await runRefresh(testContext(t), 2024, async () => source);
  const second = await t.query(internal.nflverse.storage.status, {
    season: 2024,
  });
  expect(source).toEqual(snapshot);
  expect(second.latest?.sourceFingerprint).toBe(first.latest?.sourceFingerprint);
});

test.each(["fetch", "writes"])(
  "refresh time budget expires after %s without publishing",
  async (phase) => {
    const t = makeTest(),
      old = await publish(t);
    const started = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(started);
    const context: Parameters<typeof runRefresh>[0] = {
      runMutation: async (ref, args) => {
        const result = await testContext(t).runMutation(ref, args);
        if (phase === "writes" && "rows" in args)
          clock.mockReturnValue(started + REFRESH_BUDGET_MS);
        return result;
      },
    };
    try {
      await expect(
        runRefresh(context, 2024, async () => {
          if (phase === "fetch") clock.mockReturnValue(started + REFRESH_BUDGET_MS);
          return input();
        }),
      ).rejects.toThrow("REFRESH_TIME_BUDGET_EXCEEDED");
      const status = await t.query(internal.nflverse.storage.status, {
        season: 2024,
      });
      expect(status.active).toBe(old.generation);
      expect(status.latest?.state).toBe("failed");
      expect(status.latest?.counts.players).toBe(phase === "fetch" ? 0 : 3);
    } finally {
      clock.mockRestore();
    }
  },
);

test.each(["SOURCE_SCHEMA_CHANGED:playerStats", "UNEXPECTED_SOURCE_VALUE"])(
  "unsupported source %s fails before domain writes",
  async (error) => {
    const t = makeTest(),
      old = await publish(t);
    await expect(
      runRefresh(testContext(t), 2024, async () => {
        throw new Error(error);
      }),
    ).rejects.toThrow(error);
    const status = await t.query(internal.nflverse.storage.status, {
      season: 2024,
    });
    expect(status.active).toBe(old.generation);
    expect(status.latest).toMatchObject({
      state: "failed",
      counts: emptyCounts(),
    });
  },
);

test("generation plans retain a hard total row ceiling", async () => {
  const t = makeTest();
  const generation = await t.mutation(internal.nflverse.storage.begin, {
    season: 2024,
  });
  const args = {
    generation,
    metadata: buildSeason(input()).season,
    expected: {
      ...emptyCounts(),
      players: 1,
      details: 1,
      statistics: MAX_ROWS - 2,
    },
    availableMetrics: [],
    sourceFingerprint: "a".repeat(64),
  };
  await expect(
    t.mutation(internal.nflverse.storage.plan, {
      ...args,
      expected: { ...args.expected, statistics: MAX_ROWS - 1 },
    }),
  ).rejects.toThrow("INVALID_GENERATION_PLAN");
  await t.mutation(internal.nflverse.storage.plan, args);
  await expect(t.mutation(internal.nflverse.storage.activate, { generation })).rejects.toThrow(
    "INCOMPLETE_GENERATION",
  );
});

test("production fetch/model failures never replace active data", async () => {
  const t = makeTest(),
    old = await publish(t);
  await expect(
    runRefresh(testContext(t), 2024, async () => {
      throw new Error("fetch failed");
    }),
  ).rejects.toThrow("fetch failed");
  expect((await t.query(internal.nflverse.storage.status, { season: 2024 })).active).toBe(
    old.generation,
  );
  await expect(runRefresh(testContext(t), 2024, async () => input(2023))).rejects.toThrow(
    "SOURCE_SEASON_MISMATCH",
  );
  const duplicate = input();
  duplicate.playerStats.push(duplicate.playerStats[0]);
  await expect(runRefresh(testContext(t), 2024, async () => duplicate)).rejects.toThrow(
    "Duplicate player weekly identity",
  );
  expect((await t.query(internal.nflverse.storage.status, { season: 2024 })).latest?.state).toBe(
    "failed",
  );
  expect((await t.query(api.football.playerProfile, { id: A }))?.player.passingYards).toBe(400);
});
test("a failure after domain writes keeps the previous season active", async () => {
  const t = makeTest(),
    old = await publish(t);
  const { getFunctionName } = await import("convex/server");
  const context: Parameters<typeof runRefresh>[0] = {
    runMutation: async (ref, args) => {
      // Fail the activation boundary after every bounded batch has committed.
      if (getFunctionName(ref) === "nflverse/storage:activate")
        throw new Error("activation unavailable");
      return testContext(t).runMutation(ref, args);
    },
  };
  await expect(runRefresh(context, 2024, async () => input())).rejects.toThrow(
    "activation unavailable",
  );
  const status = await t.query(internal.nflverse.storage.status, {
    season: 2024,
  });
  expect(status.active).toBe(old.generation);
  expect(status.latest?.state).toBe("failed");
  expect(status.latest?.counts.players).toBe(3);
});

test("invalid bounds and non-finite documents fail closed", async () => {
  const t = convexTest(schema, modules),
    { generation, rows } = await stage(t);
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      generation,
      batch: 0,
      rows: Array.from({ length: BATCH_ROWS + 1 }, () => rows[0]),
    }),
  ).rejects.toThrow("INVALID_BATCH");
  const data = {
    kind: "statistics",
    data: {
      playerId: A,
      name: "Test",
      position: "QB",
      team: null,
      season: 2024,
      value: NaN,
      perGame: null,
      qualified: true,
      metric: "passingYards",
      seasonType: 2,
      scopeTeam: "",
    },
  } satisfies NativeRow;
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      generation,
      batch: 0,
      rows: [data],
    }),
  ).rejects.toThrow("INVALID_BATCH");
});
