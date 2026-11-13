/// <reference types="vite/client" />
import { expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import {
  buildSeason,
  type SeasonInput,
  type SourceRow,
} from "./nflverse/model";
import { compactProjection } from "./nflverse/compact_projection";
import * as c from "./compact";
import { getFunctionName } from "convex/server";
import { bytes } from "./native";
import type { Id } from "./_generated/dataModel";
import { runRefresh, REFRESH_BUDGET_MS } from "./nflverse/refresh_runner";
const modules = import.meta.glob([
  "./**/*.ts",
  "./_generated/*.js",
  "!./**/*.test.ts",
]);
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
    full_name: ["Test Quarterback", "Other Quarterback", "Unobserved Player"][
      i
    ],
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
    runQuery: t.query as Parameters<typeof runRefresh>[0]["runQuery"],
  };
}
const options = { retention: { currentSeason: 2026, completedSeasons: 2 } };
async function publish(t: Test, source = input()) {
  const result = await runRefresh(
    testContext(t),
    source.season,
    async () => source,
    options,
  );
  return { ...result, generation: result.generation!, p: buildSeason(source) };
}
async function gc(t: Test, generation: Id<"footballGenerations">) {
  for (let i = 0; i < 3000; i++)
    if (await t.mutation(internal.nflverse.storage.cleanup, { generation }))
      return;
  throw new Error("GC_DID_NOT_TERMINATE");
}
async function content(t: Test) {
  return t.run((ctx) =>
    ctx.db.query("footballContent").withIndex("by_season_and_hash").take(30001),
  );
}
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
  expect(
    (await t.query(api.football.playerProfile, { id: later }))?.seasons,
  ).toEqual([1921]);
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
    (await t.query(api.football.teamProfile, { id: "KC", season: 2025 }))
      ?.seasonFallback,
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
  expect(
    (await t.query(api.football.playerProfile, { id: A }))?.seasons,
  ).toEqual([2024, 2023]);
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
  expect(
    (await t.query(api.football.playerProfile, { id: A }))?.player.passingYards,
  ).toBe(400);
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
  incomplete.playerStats = [
    { ...incomplete.playerStats[0], completions: "", attempts: "10" },
  ];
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
    source.playerStats = [
      { ...source.playerStats[0], completions: "1", attempts: "1e308" },
    ];
    await publish(t, source);
  }
  await expect(
    t.query(api.questions.ask, {
      question: "Test Quarterback career completion percentage",
    }),
  ).rejects.toThrow("NONFINITE_CAREER_STATISTIC");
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
  source.players = source.players
    .slice(0, 1)
    .map((p) => ({ ...p, full_name: "Zach Smith" }));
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
  } else
    await publish(
      t,
      input(1980, { players: noise, rosters: noise, playerStats: [] }),
    );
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
      (await t.query(api.questions.ask, { question })).matches?.map(
        (p) => p.playerId,
      ),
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

async function beginPlan(t: Test, source = input()) {
  const plan = await compactProjection(buildSeason(source), true);
  const status = await t.query(internal.nflverse.storage.status, {
    season: source.season,
  });
  const estimate = {
    objects: plan.objects.length,
    changedObjects: plan.objects.length,
    reusedObjects: 0,
    removedObjects: 0,
    jsonBytes: plan.jsonBytes,
    nativeIndexBytes: plan.nativeIndexBytes,
    writeBytes: plan.nativeIndexBytes + 1_000_000,
    seasonPeakBytes: plan.nativeIndexBytes + 1_000_000,
    globalPeakBytes: plan.nativeIndexBytes + 1_000_000,
  };
  const args = {
    season: source.season,
    base: status.active,
    root: plan.root,
    fingerprint: plan.fingerprint,
    metadata: plan.metadata,
    availableMetrics: [],
    estimate,
    budget: c.DEFAULT_BUDGET,
    cursorSecret: "a".repeat(64),
  };
  const generation = await t.mutation(internal.nflverse.storage.begin, args);
  return { plan, generation, args };
}
const playInput = (season = 2024, count = 121) =>
  input(season, {
    plays: Array.from({ length: count }, (_, i) => ({
      season: String(season),
      game_id: `${season}_01_KC_BUF`,
      play_id: String(i + 1),
      desc: `Play ${i + 1}`,
      qtr: "1",
      time: "10:00",
    })),
  });

test("semantic timestamp-only refresh is a strict zero-write no-op, including every receipt", async () => {
  const t = makeTest(),
    source = playInput();
  const first = await publish(t, source),
    before = await content(t);
  const changed = {
    ...source,
    retrievedAt: "2026-12-01T12:30:00Z",
    sources: source.sources.map((s) => ({
      ...s,
      retrievedAt: "2026-12-01T12:30:00Z",
    })),
  };
  const mutation = vi.fn(testContext(t).runMutation);
  const result = await runRefresh(
    { ...testContext(t), runMutation: mutation },
    2024,
    async () => changed,
    options,
  );
  expect(result.outcome).toBe("noop");
  expect(result.generation).toBe(first.generation);
  expect(result.estimate.changedObjects).toBe(0);
  expect(result.estimate.writeBytes).toBe(0);
  expect(mutation).not.toHaveBeenCalled();
  expect(await content(t)).toEqual(before);
  expect(source.retrievedAt).toBe(now);
  const a = await compactProjection(buildSeason(source), true);
  expect(a.objects.find((o) => o.key === "@root")?.data).toMatchObject({
    version: c.PROJECTION_VERSION,
  });
  expect(
    c.canonical({
      retrievedAt: "a",
      updatedAt: "b",
      sources: [{ retrievedAt: "c" }],
      date: "game-date",
    }),
  ).toEqual({ date: "game-date", sources: [{}] });
});

test("one changed play publishes only changed chunks/game/manifest; all other entity IDs survive", async () => {
  const t = makeTest(),
    source = playInput();
  await publish(t, source);
  const before = await content(t);
  const changed = structuredClone(source);
  changed.plays![60].desc = "Corrected play";
  const result = await publish(t, changed);
  const after = await content(t);
  const added = after.filter((o) => o.generation === result.generation);
  expect(added.filter((o) => o.data.kind === "plays")).toHaveLength(1);
  expect(added.filter((o) => o.data.kind === "game")).toHaveLength(1);
  expect(
    added.filter((o) =>
      [
        "player",
        "team",
        "totals",
        "appearances",
        "source",
        "search",
        "postings",
      ].includes(o.data.kind),
    ),
  ).toEqual([]);
  expect(result.estimate.changedObjects).toBe(added.length);
  expect(result.estimate.reusedObjects).toBeGreaterThan(100);
  const unchanged = before.filter((o) =>
    ["player", "team", "totals", "appearances"].includes(o.data.kind),
  );
  await gc(t, result.generation);
  const remaining = await content(t);
  for (const row of unchanged)
    expect(remaining.find((r) => r.hash === row.hash)).toEqual(row);
  expect(remaining).toHaveLength(result.estimate.objects);
  expect(
    await t.mutation(internal.nflverse.storage.cleanup, {
      generation: result.generation,
    }),
  ).toBe(true);
});

test("complete native DTOs expand metrics from catalog without changing nulls, labels, stints or ordering", async () => {
  const t = makeTest(),
    source = playInput(2024, 2),
    p = buildSeason(source);
  await publish(t, source);
  const dataset = await t.query(api.football.dataset, { season: 2024 });
  expect(dataset?.players).toEqual(p.players);
  for (const row of p.players) {
    const profile = await t.query(api.football.playerProfile, { id: row.id });
    const detail = p.details.find((d) => d.playerId === row.id)!.detail;
    expect(profile?.metrics).toEqual(detail.metrics);
    expect(profile?.gameStats).toEqual(detail.gameStats);
    expect(profile?.games).toEqual(detail.games);
  }
  for (const row of p.teams) {
    const profile = await t.query(api.football.teamProfile, {
      id: row.team.id,
    });
    expect(profile?.players).toEqual(row.players);
    expect(profile?.metrics).toEqual(row.metrics);
  }
  for (const row of p.games) {
    const profile = await t.query(api.football.gameProfile, {
      id: row.game.id,
    });
    expect(profile?.playerStats).toEqual(row.playerStats);
    expect(profile?.teamStats).toEqual(row.teamStats);
    expect(profile?.plays).toEqual(row.plays);
  }
  const stored = await content(t);
  for (const row of stored) {
    expect(bytes(row)).toBeLessThanOrEqual(c.MAX_DOCUMENT_BYTES);
    expect(JSON.stringify(row)).not.toContain('"displayValue"');
    expect(JSON.stringify(row)).not.toContain('"label"');
  }
  expect(stored.some((r) => r.data.kind === "totals")).toBe(true);
});

test("canonical totals reproduce every pure-model statistic including qualification and scopes", async () => {
  const source = input();
  source.playerStats[0].attempts = "";
  const p = buildSeason(source),
    plan = await compactProjection(p, true);
  const { QUESTION_METRICS } = await import("../src/lib/nfl-question-catalog");
  const totals = plan.objects.flatMap((o) =>
    o.data.kind === "totals" ? o.data.items : [],
  );
  for (const [key, rows] of Object.entries(p.statistics)) {
    const [, metric, type, , team] = key.split("/");
    const descriptor = QUESTION_METRICS.find((m) => m.key === metric)!;
    const actual = totals
      .flatMap((r) => {
        const o = c.observation(
          r,
          descriptor,
          +type,
          team === "all" ? "" : team,
          source.season,
        );
        return o ? [o] : [];
      })
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name) || a.playerId.localeCompare(b.playerId),
      );
    expect(actual, key).toEqual(rows);
  }
});

test("private sentinel observations are compact and never leak into public aggregates", async () => {
  const t = makeTest(),
    source = inputWithSentinels();
  const baseline = { ...source, playerStats: source.playerStats.slice(0, -2) };
  await publish(t, baseline);
  const publicViews = async () =>
    Promise.all([
      t.query(api.football.dataset, {}),
      t.query(api.football.playerProfile, { id: A }),
      t.query(api.football.teamProfile, { id: "KC" }),
      t.query(api.questions.ask, { question: "most passing yards in 2024" }),
    ]);
  const before = await publicViews();
  await publish(t, source);
  expect(await publicViews()).toEqual(before);
  const stored = (await content(t)).filter(
    (o) => o.data.kind === "unattributed",
  );
  expect(stored).toHaveLength(2);
  expect(stored.map((o) => o.key)).toEqual(
    expect.arrayContaining(["unattributed/4", "unattributed/5"]),
  );
  expect(await t.query(api.football.playerProfile, { id: "0" })).toBeNull();
});

test("dry-run admits or rejects without ANY writes; tiny per-season/global/write budgets fail closed", async () => {
  const t = makeTest();
  const mutation = vi.fn(testContext(t).runMutation);
  const context = { ...testContext(t), runMutation: mutation };
  const plan = await runRefresh(context, 2024, async () => input(), {
    ...options,
    dryRun: true,
  });
  expect(plan).toMatchObject({
    outcome: "planned",
    generation: null,
    admitted: true,
  });
  for (const key of [
    "seasonPeakBytes",
    "globalPeakBytes",
    "writeBytes",
  ] as const) {
    const budget = { ...c.DEFAULT_BUDGET, [key]: 0 };
    const rejected = await runRefresh(context, 2024, async () => input(), {
      ...options,
      dryRun: true,
      budget,
    });
    expect(rejected.admitted).toBe(false);
    expect(rejected.violations).toContain(key);
    await expect(
      runRefresh(context, 2024, async () => input(), { ...options, budget }),
    ).rejects.toThrow("ADMISSION_BUDGET");
  }
  expect(mutation).not.toHaveBeenCalled();
  expect(await content(t)).toEqual([]);
  expect(
    (await t.query(internal.nflverse.storage.status, { season: 2024 })).latest,
  ).toBeNull();
});

test("mutation rechecks global admission and stale base before writing control rows", async () => {
  const t = makeTest(),
    { args, generation } = await beginPlan(t);
  await t.mutation(internal.nflverse.storage.fail, {
    generation,
    error: "test",
  });
  await expect(
    t.mutation(internal.nflverse.storage.begin, {
      ...args,
      budget: { ...c.DEFAULT_BUDGET, globalPeakBytes: 1 },
    }),
  ).rejects.toThrow("ADMISSION_BUDGET");
  expect(
    (await t.query(internal.nflverse.storage.status, { season: 2024 })).latest
      ?._id,
  ).toBe(generation);
  await publish(t);
  await expect(
    t.mutation(internal.nflverse.storage.begin, args),
  ).rejects.toThrow("STALE_BASE");
});

test("staged batches are idempotent, reject gaps/duplicate keys, and rollback invalid sibling writes", async () => {
  const t = makeTest(),
    { plan, generation } = await beginPlan(t);
  const first = {
    generation,
    batch: 0,
    objects: plan.objects.slice(0, 2),
    retired: [],
  };
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      ...first,
      objects: [first.objects[0], first.objects[0]],
    }),
  ).rejects.toThrow("DUPLICATE_CONTENT_KEY");
  expect(await content(t)).toEqual([]);
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      ...first,
      objects: [
        first.objects[0],
        { ...first.objects[1], hash: "0".repeat(64) },
      ],
    }),
  ).rejects.toThrow("INVALID_CONTENT");
  expect(await content(t)).toEqual([]);
  expect(await t.mutation(internal.nflverse.storage.put, first)).toBe(2);
  const before = await content(t);
  expect(await t.mutation(internal.nflverse.storage.put, first)).toBe(2);
  expect(await content(t)).toEqual(before);
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      ...first,
      objects: [...first.objects].reverse(),
    }),
  ).rejects.toThrow("BATCH_CHANGED");
  await expect(
    t.mutation(internal.nflverse.storage.put, { ...first, batch: 10 }),
  ).rejects.toThrow("BATCH_OUT_OF_ORDER");
  await expect(
    t.mutation(internal.nflverse.storage.put, { ...first, batch: 1 }),
  ).rejects.toThrow("DUPLICATE_CONTENT_KEY");
  await expect(
    t.mutation(internal.nflverse.storage.activate, { generation }),
  ).rejects.toThrow("INCOMPLETE_GENERATION");
  expect(await t.query(api.football.seasons, {})).toEqual([]);
  await t.mutation(internal.nflverse.storage.fail, {
    generation,
    error: "abort",
  });
  await gc(t, generation);
  expect(await content(t)).toEqual([]);
});

test.each(["fetch", "projection", "put", "activate"])(
  "%s failure preserves the last known good atomic snapshot",
  async (boundary) => {
    const t = makeTest(),
      old = await publish(t),
      before = await t.query(api.football.dataset, {});
    const source = input();
    source.playerStats[0].passing_yards = "201";
    let staged = false;
    const context: Parameters<typeof runRefresh>[0] = {
      ...testContext(t),
      runMutation: async (ref, args) => {
        const name = getFunctionName(ref);
        if (name.endsWith(":put")) {
          expect(await t.query(api.football.dataset, {})).toEqual(before);
          if (boundary === "put" && staged) throw new Error("put failure");
          staged = true;
        }
        if (name.endsWith(":activate")) {
          expect(await t.query(api.football.dataset, {})).toEqual(before);
          if (boundary === "activate" || boundary === "put")
            throw new Error(`${boundary} failure`);
        }
        return testContext(t).runMutation(ref, args);
      },
    };
    await expect(
      runRefresh(
        context,
        2024,
        async () => {
          if (boundary === "fetch") throw new Error("fetch failure");
          if (boundary === "projection")
            source.playerStats.push(source.playerStats[0]);
          return source;
        },
        options,
      ),
    ).rejects.toThrow();
    const status = await t.query(internal.nflverse.storage.status, {
      season: 2024,
    });
    expect(status.active).toBe(old.generation);
    expect(await t.query(api.football.dataset, {})).toEqual(before);
    if (status.latest?.state === "failed") await gc(t, status.latest._id);
    expect(await t.query(api.football.dataset, {})).toEqual(before);
  },
);

test("lease fences parallel refreshes and expired writers; watchdog cleanup preserves active", async () => {
  const t = makeTest(),
    old = await publish(t),
    source = input();
  source.playerStats = [];
  const { generation, args, plan } = await beginPlan(t, source);
  await expect(
    t.mutation(internal.nflverse.storage.begin, args),
  ).rejects.toThrow("REFRESH_BUSY");
  await expect(
    t.mutation(internal.nflverse.storage.cleanup, { generation }),
  ).rejects.toThrow("CANNOT_CLEAN_PENDING");
  await t.run((ctx) => ctx.db.patch(generation, { leaseUntil: 1 }));
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      generation,
      batch: 0,
      objects: plan.objects.slice(0, 1),
      retired: [],
    }),
  ).rejects.toThrow("GENERATION_NOT_WRITABLE");
  await t.mutation(internal.nflverse.storage.fail, {
    generation,
    error: "Refresh lease expired",
  });
  await gc(t, generation);
  expect(
    (await t.query(internal.nflverse.storage.status, { season: 2024 })).active,
  ).toBe(old.generation);
});

test("GC checks current references after later snapshots reuse retired hashes; deletion is bounded", async () => {
  const t = makeTest(),
    original = playInput(),
    first = await publish(t, original);
  const changed = structuredClone(original);
  changed.plays![0].desc = "correction";
  const second = await publish(t, changed);
  const third = await publish(t, original); // content hashes reused before old GC runs
  const before = await content(t);
  await t.mutation(internal.nflverse.storage.cleanup, {
    generation: second.generation,
  });
  const after = await content(t);
  expect(before.length - after.length).toBeLessThanOrEqual(16);
  await gc(t, first.generation);
  await gc(t, second.generation);
  await gc(t, third.generation);
  expect(await content(t)).toHaveLength(third.estimate.objects);
  expect(
    (await t.query(api.football.gameProfile, { id: "2024_01_KC_BUF" }))
      ?.plays[0].text,
  ).toBe("Play 1");
});

test("play API paginates first <=50 native plays, binds signed cursor to game AND snapshot", async () => {
  const t = makeTest(),
    source = playInput();
  await publish(t, source);
  const first = await t.query(api.football.gameProfile, {
    id: "2024_01_KC_BUF",
  });
  expect(first?.plays).toHaveLength(50);
  expect(first?.playCount).toBe(121);
  expect(first?.playDetailAvailable).toBe(true);
  const cursor = first!.nextPlayCursor!;
  const second = await t.query(api.football.gamePlays, {
    id: "2024_01_KC_BUF",
    cursor,
  });
  expect(second.plays[0].id).toBe("51");
  expect(second.plays).toHaveLength(50);
  const third = await t.query(api.football.gamePlays, {
    id: "2024_01_KC_BUF",
    cursor: second.nextCursor!,
  });
  expect(third.plays).toHaveLength(21);
  expect(third.nextCursor).toBeNull();
  await expect(
    t.query(api.football.gamePlays, { id: "2024_02_KC_BUF", cursor }),
  ).rejects.toThrow("INVALID_OR_STALE_PLAY_CURSOR");
  const forged = JSON.parse(atob(cursor));
  forged[2] = 60;
  await expect(
    t.query(api.football.gamePlays, {
      id: "2024_01_KC_BUF",
      cursor: btoa(JSON.stringify(forged)),
    }),
  ).rejects.toThrow("INVALID_OR_STALE_PLAY_CURSOR");
  const changed = structuredClone(source);
  changed.plays![0].desc = "correction";
  await publish(t, changed);
  await expect(
    t.query(api.football.gamePlays, { id: "2024_01_KC_BUF", cursor }),
  ).rejects.toThrow("INVALID_OR_STALE_PLAY_CURSOR");
  for (const limit of [0, 51, 1.5])
    await expect(
      t.query(api.football.gamePlays, { id: "2024_01_KC_BUF", limit }),
    ).rejects.toThrow("INVALID_PLAY_LIMIT");
});

test("historical summary retention excludes PBP upstream, exposes unavailable detail and coverage", async () => {
  const t = makeTest();
  const fetcher = vi.fn(async () => playInput(2023));
  const result = await runRefresh(testContext(t), 2023, fetcher, options);
  expect(result.playDetailRetained).toBe(false);
  expect(fetcher).toHaveBeenCalledWith(2023, false);
  expect((await content(t)).some((o) => o.data.kind === "plays")).toBe(false);
  const game = await t.query(api.football.gameProfile, {
    id: "2023_01_KC_BUF",
  });
  expect(game).toMatchObject({
    plays: [],
    playCount: 0,
    playDetailAvailable: false,
    nextPlayCursor: null,
  });
  expect(game?.playerStats).toHaveLength(2);
  expect(
    (
      await t.query(api.football.directory, { season: 2023, kind: "games" })
    )?.coverage.every(
      (c) => c.playDetailAvailable === false && c.gamesWithPlays === 0,
    ),
  ).toBe(true);
  const { seasonAssets } = await import("./nflverse/source");
  expect(seasonAssets(2023, false).some((a) => a.dataset === "plays")).toBe(
    false,
  );
  for (const completedSeasons of [-1, 6, 1.5])
    expect(() =>
      c.retainPlays(2023, { currentSeason: 2026, completedSeasons }),
    ).toThrow("INVALID_RETENTION");
});

test("retention reduction removes only retired play chunks and stales old cursors", async () => {
  const t = makeTest(),
    source = playInput();
  await publish(t, source);
  const old = await t.query(api.football.gameProfile, { id: "2024_01_KC_BUF" });
  const next = await runRefresh(testContext(t), 2024, async () => source, {
    retention: { currentSeason: 2026, completedSeasons: 1 },
  });
  await gc(t, next.generation!);
  expect((await content(t)).some((o) => o.data.kind === "plays")).toBe(false);
  await expect(
    t.query(api.football.gamePlays, {
      id: "2024_01_KC_BUF",
      cursor: old!.nextPlayCursor!,
    }),
  ).rejects.toThrow("INVALID_OR_STALE_PLAY_CURSOR");
});

test("native chunk byte bounds split large text and reject a single oversized play before writes", async () => {
  const source = playInput(2024, 100);
  source.plays = source.plays!.map((p) => ({ ...p, desc: "é".repeat(2000) }));
  const plan = await compactProjection(buildSeason(source), true);
  expect(
    plan.objects.filter((o) => o.data.kind === "plays").length,
  ).toBeGreaterThan(2);
  expect(
    plan.objects.every((o) => bytes(o) + 512 <= c.MAX_DOCUMENT_BYTES),
  ).toBe(true);
  source.plays![0].desc = "é".repeat(40_000);
  const t = makeTest();
  await expect(publish(t, source)).rejects.toThrow("NATIVE_DOCUMENT_TOO_LARGE");
  expect(await content(t)).toEqual([]);
});

test("indexed search preserves substring normalization ranking and retrieval-level offsets", async () => {
  const t = makeTest(),
    source = input();
  source.rosters[0].full_name = "Á.J. Quarterback";
  source.players = source.rosters;
  await publish(t, source);
  for (const query of ["aj", "Á.J.", "quarter", "rterback"]) {
    const result = await t.query(api.football.search, {
      season: 2024,
      query,
      limit: 1,
    });
    expect(result.players.length).toBe(1);
  }
  const all = await t.query(api.football.search, {
    season: 2024,
    query: "quarter",
  });
  const next = await t.query(api.football.search, {
    season: 2024,
    query: "quarter",
    offset: 1,
    limit: 1,
  });
  expect(next.players).toEqual(all.players.slice(1, 2));
  expect(next.total).toBe(all.total);
  const blank = await t.query(api.football.search, { season: 2024, query: "" });
  expect(
    (
      await t.query(api.football.search, {
        season: 2024,
        query: "",
        offset: 1,
        limit: 1,
      })
    ).players,
  ).toEqual(blank.players.slice(1, 2));
  expect(
    (
      await t.query(api.football.search, {
        season: 2024,
        query: "",
        position: "WR",
      })
    ).total,
  ).toBe(0);
});

test("refresh deadline and malformed input stop before writes", async () => {
  const t = makeTest(),
    start = Date.now(),
    clock = vi.spyOn(Date, "now").mockReturnValue(start);
  try {
    await expect(
      runRefresh(
        testContext(t),
        2024,
        async () => {
          clock.mockReturnValue(start + REFRESH_BUDGET_MS);
          return input();
        },
        options,
      ),
    ).rejects.toThrow("REFRESH_TIME_BUDGET_EXCEEDED");
  } finally {
    clock.mockRestore();
  }
  await expect(
    runRefresh(testContext(t), 2024, async () => input(2023), options),
  ).rejects.toThrow("SOURCE_SEASON_MISMATCH");
  expect(await content(t)).toEqual([]);
});

test("provenance content changes only source objects, not player/game facts", async () => {
  const t = makeTest(),
    source = input();
  await publish(t, source);
  const changed = structuredClone(source);
  changed.sources[0].license = "Corrected license";
  const next = await publish(t, changed);
  const added = (await content(t)).filter(
    (o) => o.generation === next.generation,
  );
  expect(
    added.filter((o) => !["source", "index", "manifest"].includes(o.data.kind)),
  ).toEqual([]);
  expect((await t.query(api.football.sources, {})).sources[0].license).toBe(
    "Corrected license",
  );
});

test("one corrected score does not rewrite another game's facts or players", async () => {
  const t = makeTest(),
    source = input();
  await publish(t, source);
  const changed = structuredClone(source);
  changed.schedules[0].home_score = "21";
  const next = await publish(t, changed);
  const added = (await content(t)).filter(
    (o) => o.generation === next.generation,
  );
  expect(added.filter((o) => o.data.kind === "game").map((o) => o.key)).toEqual(
    ["g/2024_01_KC_BUF"],
  );
  expect(
    added.filter((o) =>
      ["player", "appearances", "totals", "plays"].includes(o.data.kind),
    ),
  ).toEqual([]);
});

test("older changed source receipts cannot replace current content; identical older receipts no-op", async () => {
  const t = makeTest(),
    old = await publish(t);
  const source = input(2024, { retrievedAt: "2025-01-01T00:00:00Z" });
  expect((await publish(t, source)).outcome).toBe("noop");
  source.playerStats[0].passing_yards = "201";
  await expect(publish(t, source)).rejects.toThrow("STALE_SOURCE");
  expect(
    (await t.query(internal.nflverse.storage.status, { season: 2024 })).active,
  ).toBe(old.generation);
});

test("deleted games and players are absent after swap; GC retains every other season", async () => {
  const t = makeTest(),
    source = input();
  await publish(t, source);
  await publish(t, input(2023));
  const priorSeason = await t.query(api.football.dataset, { season: 2023 });
  const changed = structuredClone(source);
  changed.players = changed.players.filter((p) => p.gsis_id !== C);
  changed.rosters = changed.rosters.filter((p) => p.gsis_id !== C);
  changed.schedules = changed.schedules.slice(0, 1);
  changed.playerStats = changed.playerStats.filter((r) => r.week === "1");
  const next = await publish(t, changed);
  await gc(t, next.generation);
  expect(
    (await t.query(api.football.dataset, { season: 2024 }))?.players.some(
      (p) => p.id === C,
    ),
  ).toBe(false);
  expect(
    await t.query(api.football.gameProfile, { id: "2024_02_KC_BUF" }),
  ).toBeNull();
  expect(await t.query(api.football.dataset, { season: 2023 })).toEqual(
    priorSeason,
  );
  expect(
    (await content(t)).some(
      (o) => o.season === 2024 && o.key === "g/2024_02_KC_BUF",
    ),
  ).toBe(false);
});

test("search hydrates only requested players and passes offsets into native posting retrieval", async () => {
  const { Snapshot } = await import("./read");
  const t = makeTest();
  await publish(t);
  const all = vi.spyOn(Snapshot.prototype, "players"),
    single = vi.spyOn(Snapshot.prototype, "player"),
    pages = vi.spyOn(Snapshot.prototype, "postingSlice");
  try {
    await t.query(api.football.search, {
      query: "",
      offset: 1,
      limit: 1,
      season: 2024,
    });
    expect(all).not.toHaveBeenCalled();
    expect(single).toHaveBeenCalledTimes(1);
    expect(pages).toHaveBeenCalledWith("browse//", 1, 1);
    single.mockClear();
    await t.query(api.football.search, {
      query: "quarterback",
      limit: 1,
      season: 2024,
    });
    expect(all).not.toHaveBeenCalled();
    expect(single).toHaveBeenCalledTimes(1);
  } finally {
    all.mockRestore();
    single.mockRestore();
    pages.mockRestore();
  }
});

test("broad substring candidates fail explicitly while blank indexed browse still pages", async () => {
  const t = makeTest(),
    source = input();
  const roster = Array.from({ length: 1001 }, (_, i) => ({
    gsis_id: `00-${String(1000 + i).padStart(7, "0")}`,
    season: "2024",
    team: "KC",
    position: "WR",
    full_name: `Common Name ${i}`,
  }));
  source.players = roster;
  source.rosters = roster;
  source.playerStats = [];
  await publish(t, source);
  await expect(
    t.query(api.football.search, { season: 2024, query: "common" }),
  ).rejects.toThrow("over 1,000 candidates");
  const page = await t.query(api.football.search, {
    season: 2024,
    query: "",
    offset: 950,
    limit: 50,
    position: "WR",
  });
  expect(page.total).toBe(1001);
  expect(page.players).toHaveLength(50);
  expect(page.hasMore).toBe(true);
}, 20_000);

test("scheduled watchdog actually fails an abandoned lease and safely completes cleanup", async () => {
  vi.useFakeTimers();
  try {
    const t = makeTest(),
      { generation } = await beginPlan(t);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    const status = await t.query(internal.nflverse.storage.status, {
      season: 2024,
    });
    expect(status.active).toBeNull();
    expect(status.pending).toBeNull();
    expect(status.latest).toMatchObject({
      _id: generation,
      state: "failed",
      gcDone: true,
    });
    expect(await content(t)).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

test("bounded reference reads, missing children, and non-finite facts reject whole batches", async () => {
  const t = makeTest(),
    { generation } = await beginPlan(t);
  const make = async (key: string, data: c.Content) => ({
    key,
    data,
    hash: await c.contentHash(key, data),
  });
  const missing = await make("list/test", {
    kind: "list",
    pages: ["a".repeat(64)],
    count: 1,
  });
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      generation,
      batch: 0,
      objects: [missing],
      retired: [],
    }),
  ).rejects.toThrow("MISSING_CONTENT_CHILD");
  const excessive = await make("list/test", {
    kind: "list",
    pages: Array.from({ length: c.MAX_BATCH_REFERENCES + 1 }, () =>
      "a".repeat(64),
    ),
    count: 129,
  });
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      generation,
      batch: 0,
      objects: [excessive],
      retired: [],
    }),
  ).rejects.toThrow("BATCH_REFERENCE_LIMIT");
  await expect(
    t.mutation(internal.nflverse.storage.put, {
      generation,
      batch: 0,
      objects: [
        {
          key: "bad",
          hash: "a".repeat(64),
          data: {
            kind: "totals",
            items: [
              {
                playerId: A,
                name: "Test",
                team: null,
                position: "QB",
                scopes: [
                  {
                    seasonType: 2,
                    scopeTeam: "",
                    games: 1,
                    metrics: [{ c: 0, k: 0, v: NaN }],
                    completeKeys: [],
                  },
                ],
              },
            ],
          },
        },
      ],
      retired: [],
    }),
  ).rejects.toThrow("NONFINITE_CONTENT");
  expect(await content(t)).toEqual([]);
});

test("one-team scopes share canonical facts rather than duplicating all/team totals", async () => {
  const plan = await compactProjection(buildSeason(input()), true);
  const totals = plan.objects.flatMap((o) =>
    o.data.kind === "totals" ? o.data.items : [],
  );
  for (const row of totals) {
    expect(row.scopes).toHaveLength(2);
    expect(row.scopes[1]).toMatchObject({
      sameAs: 0,
      metrics: [],
      completeKeys: [],
    });
    expect(c.resolveScope(row, row.scopes[1]).metrics).toEqual(
      row.scopes[0].metrics,
    );
  }
});

test("byte-split native play chunks page across chunk boundaries without skipping", async () => {
  const t = makeTest(),
    source = playInput(2024, 100);
  source.plays = source.plays!.map((p) => ({ ...p, desc: "é".repeat(2000) }));
  await publish(t, source);
  const a = await t.query(api.football.gamePlays, { id: "2024_01_KC_BUF" });
  const b = await t.query(api.football.gamePlays, {
    id: "2024_01_KC_BUF",
    cursor: a.nextCursor!,
  });
  expect([...a.plays, ...b.plays].map((p) => p.id)).toEqual(
    Array.from({ length: 100 }, (_, i) => String(i + 1)),
  );
  expect(b.nextCursor).toBeNull();
});

test("production omits transient metric-row expansion without changing content or availability", async () => {
  const { consumeSeason } = await import("./nflverse/model");
  const full = buildSeason(input());
  const lean = consumeSeason(input(), { statistics: false });
  expect(lean.statistics).toEqual({});
  const a = await compactProjection(full, true),
    b = await compactProjection(lean, true);
  expect(b).toEqual(a);
  expect(c.metricAvailability(b.objects, 2024)).toEqual(
    [
      ...new Set(
        Object.keys(full.statistics).map((k) =>
          k.split("/").slice(1, 3).join("/"),
        ),
      ),
    ].sort(),
  );
});

test("an empty source projection fails before writes and cannot erase last-known-good data", async () => {
  const t = makeTest(),
    old = await publish(t);
  const empty = input(2024, {
    players: [],
    rosters: [],
    schedules: [],
    playerStats: [],
    teamStats: [],
  });
  const mutation = vi.fn(testContext(t).runMutation);
  await expect(
    runRefresh(
      { ...testContext(t), runMutation: mutation },
      2024,
      async () => empty,
      options,
    ),
  ).rejects.toThrow("EMPTY_SEASON_PROJECTION");
  expect(mutation).not.toHaveBeenCalled();
  expect(
    (await t.query(internal.nflverse.storage.status, { season: 2024 })).active,
  ).toBe(old.generation);
});

test("storage accounting includes journals and retained controls; GC releases exact reservations", async () => {
  const t = makeTest(),
    source = input(),
    first = await publish(t, source);
  const before = await t.query(internal.nflverse.storage.status, {
    season: 2024,
  });
  expect(before.storedBytes).toBeGreaterThan(
    first.estimate.nativeIndexBytes + c.CONTROL_BYTES,
  );
  source.playerStats[0].passing_yards = "201";
  const next = await publish(t, source);
  await gc(t, first.generation);
  await gc(t, next.generation);
  const status = await t.query(internal.nflverse.storage.status, {
    season: 2024,
  });
  expect(status.storedBytes).toBe(
    (await content(t)).reduce((sum, row) => sum + row.estimatedBytes, 0) +
      c.CONTROL_BYTES,
  );
  expect(status.globalBytes).toBe(status.storedBytes);
  expect(status.pending).toBeNull();
});

function permutations<T>(values: T[]): T[][] {
  return values.length === 0
    ? [[]]
    : values.flatMap((value, i) =>
        permutations(values.filter((_, j) => j !== i)).map((rest) => [
          value,
          ...rest,
        ]),
      );
}
async function failBeforeActivation(t: Test, source: SeasonInput) {
  const context: Parameters<typeof runRefresh>[0] = {
    ...testContext(t),
    runMutation: async (ref, args) => {
      if (getFunctionName(ref).endsWith(":activate"))
        throw new Error("injected activation failure");
      return testContext(t).runMutation(ref, args);
    },
  };
  await expect(
    runRefresh(context, source.season, async () => source, options),
  ).rejects.toThrow("injected activation failure");
  return (
    await t.query(internal.nflverse.storage.status, { season: source.season })
  ).latest!._id;
}

test.each(
  permutations([0, 1, 2, 3]).map((order) => [order.join(""), order] as const),
)(
  "GC order %s preserves hashes shared by failed, retired and current generations",
  async (_, order) => {
    const t = makeTest(),
      original = playInput();
    const first = await publish(t, original);
    const changed = structuredClone(original);
    changed.plays![0].desc = "reused failed-run hash";
    const failed = await failBeforeActivation(t, changed);
    const next = await publish(t, changed); // reuses failed-run content, not new ownership
    const current = await publish(t, original); // resurrects first-generation hashes
    const ids = [first.generation, failed, next.generation, current.generation];
    for (const i of order) {
      await gc(t, ids[i]);
      expect(
        (await t.query(api.football.gameProfile, { id: "2024_01_KC_BUF" }))
          ?.plays[0].text,
      ).toBe("Play 1");
    }
    const rows = await content(t);
    expect(rows).toHaveLength(current.estimate.objects);
    const status = await t.query(internal.nflverse.storage.status, {
      season: 2024,
    });
    expect(status.storedBytes).toBe(
      rows.reduce((n, row) => n + row.estimatedBytes, 0) + c.CONTROL_BYTES,
    );
    expect(status.globalBytes).toBe(status.storedBytes);
    expect(
      await t.run((ctx) =>
        ctx.db
          .query("footballBatches")
          .withIndex("by_generation_and_batch")
          .take(1),
      ),
    ).toEqual([]);
  },
);

test.each(
  permutations([0, 1, 2]).map((order) => [order.join(""), order] as const),
)(
  "failed-run reuse GC order %s never leaks objects or removes the active snapshot",
  async (_, order) => {
    const t = makeTest(),
      original = playInput();
    const active = await publish(t, original);
    const changed = structuredClone(original);
    changed.plays![0].desc = "abandoned shared hash";
    const failedA = await failBeforeActivation(t, changed);
    const failedB = await failBeforeActivation(t, changed);
    const ids = [active.generation, failedA, failedB];
    for (const i of order) await gc(t, ids[i]);
    const rows = await content(t);
    expect(rows).toHaveLength(active.estimate.objects);
    const status = await t.query(internal.nflverse.storage.status, {
      season: 2024,
    });
    // Latest failure is deliberately retained for diagnostics, in addition to active.
    expect(status.storedBytes).toBe(
      rows.reduce((n, row) => n + row.estimatedBytes, 0) + 2 * c.CONTROL_BYTES,
    );
    expect(status.active).toBe(active.generation);
  },
);

test("every staged batch boundary rolls back visibility, and lost activation replies do not undo publication", async () => {
  const source = playInput();
  const plan = await compactProjection(buildSeason(source), true);
  const batches = c.publicationBatches(plan.objects, []);
  expect(batches.length).toBeGreaterThan(1);
  for (let stop = 0; stop <= batches.length; stop++) {
    const t = makeTest();
    let puts = 0;
    const context: Parameters<typeof runRefresh>[0] = {
      ...testContext(t),
      runMutation: async (ref, args) => {
        const name = getFunctionName(ref);
        if (name.endsWith(":put")) {
          expect(await t.query(api.football.seasons, {})).toEqual([]);
          if (puts++ === stop) throw new Error("injected boundary");
        }
        if (name.endsWith(":activate")) throw new Error("injected boundary");
        return testContext(t).runMutation(ref, args);
      },
    };
    await expect(
      runRefresh(context, 2024, async () => source, options),
    ).rejects.toThrow("injected boundary");
    const status = await t.query(internal.nflverse.storage.status, {
      season: 2024,
    });
    expect(status.active).toBeNull();
    await gc(t, status.latest!._id);
    expect(await content(t)).toEqual([]);
    expect(
      (await t.query(internal.nflverse.storage.status, { season: 2024 }))
        .storedBytes,
    ).toBe(c.CONTROL_BYTES);
  }
  const t = makeTest();
  const context: Parameters<typeof runRefresh>[0] = {
    ...testContext(t),
    runMutation: async (ref, args) => {
      const result = await testContext(t).runMutation(ref, args);
      if (getFunctionName(ref).endsWith(":activate"))
        throw new Error("lost reply");
      return result;
    },
  };
  await expect(
    runRefresh(context, 2024, async () => source, options),
  ).rejects.toThrow("lost reply");
  expect(await t.query(api.football.seasons, {})).toEqual([2024]);
  expect(
    (await runRefresh(testContext(t), 2024, async () => source, options))
      .outcome,
  ).toBe("noop");
});

test("signed cursors survive noops and failed refreshes but never revive after hash resurrection or GC", async () => {
  const t = makeTest(),
    source = playInput();
  const first = await publish(t, source);
  const page = await t.query(api.football.gamePlays, {
    id: "2024_01_KC_BUF",
    limit: 7,
  });
  const cursor = page.nextCursor!;
  const changed = structuredClone(source);
  changed.plays![0].desc = "correction";
  await failBeforeActivation(t, changed);
  expect(
    (
      await t.query(api.football.gamePlays, {
        id: "2024_01_KC_BUF",
        cursor,
        limit: 1,
      })
    ).plays[0].id,
  ).toBe("8");
  expect((await publish(t, source)).outcome).toBe("noop");
  const second = await publish(t, changed);
  const third = await publish(t, source);
  await gc(t, first.generation);
  await gc(t, second.generation);
  await gc(t, third.generation);
  await expect(
    t.query(api.football.gamePlays, { id: "2024_01_KC_BUF", cursor }),
  ).rejects.toThrow("INVALID_OR_STALE_PLAY_CURSOR");
  const fresh = await t.query(api.football.gamePlays, { id: "2024_01_KC_BUF" });
  const forged = JSON.parse(atob(cursor));
  forged[0] = JSON.parse(atob(fresh.nextCursor!))[0];
  await expect(
    t.query(api.football.gamePlays, {
      id: "2024_01_KC_BUF",
      cursor: btoa(JSON.stringify(forged)),
    }),
  ).rejects.toThrow("INVALID_OR_STALE_PLAY_CURSOR");
});

test("a correctly hashed manifest cannot misaddress an index shard or reference a non-index child", async () => {
  for (const wrongKind of [false, true]) {
    const t = makeTest(),
      { generation, plan } = await beginPlan(t);
    const leaf = plan.objects[0];
    const bucket = c.shard(leaf.key);
    const data: c.Content = {
      kind: "index",
      entries: [{ key: leaf.key, hash: leaf.hash }],
    };
    const key = `@index/${bucket}`;
    const index = { key, data, hash: await c.contentHash(key, data) };
    const pages: (string | null)[] = Array(c.SHARDS).fill(null);
    pages[wrongKind ? bucket : (bucket + 1) % c.SHARDS] = wrongKind
      ? leaf.hash
      : index.hash;
    const manifest: c.Content = {
      kind: "manifest",
      version: c.PROJECTION_VERSION,
      teamIds: [],
      pages,
    };
    const root = {
      key: "@root",
      data: manifest,
      hash: await c.contentHash("@root", manifest),
    };
    await expect(
      t.mutation(internal.nflverse.storage.put, {
        generation,
        batch: 0,
        objects: [leaf, index, root],
        retired: [],
      }),
    ).rejects.toThrow("INVALID_MANIFEST_REFERENCE");
    expect(await content(t)).toEqual([]); // reject the entire sibling transaction
  }
});

test("Free admission reserves five copies and cannot be overridden above the global headroom ceiling", async () => {
  expect(c.estimatedBytes({ text: "é" })).toBe(5 * bytes({ text: "é" }) + 1024);
  const t = makeTest(),
    mutation = vi.fn(testContext(t).runMutation);
  for (const globalPeakBytes of [
    c.FREE_GLOBAL_BYTES + 1,
    500_000_000,
    900 * 1024 ** 2,
  ]) {
    await expect(
      runRefresh(
        { ...testContext(t), runMutation: mutation },
        2024,
        async () => input(),
        {
          ...options,
          budget: { ...c.DEFAULT_BUDGET, globalPeakBytes },
        },
      ),
    ).rejects.toThrow("INVALID_BUDGET");
  }
  expect(mutation).not.toHaveBeenCalled();
  expect(c.DEFAULT_BUDGET.globalPeakBytes).toBeLessThan(500_000_000);
});

test("control metadata cannot exceed the reserved control footprint before any write", async () => {
  const staged = makeTest(),
    { args } = await beginPlan(staged);
  const t = makeTest();
  await expect(
    t.mutation(internal.nflverse.storage.begin, {
      ...args,
      availableMetrics: Array(256).fill("x".repeat(1000)),
    }),
  ).rejects.toThrow("INVALID_PLAN");
  expect(
    (await t.query(internal.nflverse.storage.status, { season: 2024 })).latest,
  ).toBeNull();
});

test("allocation-light canonical JSON exactly matches mutation-side canonical hashing inputs", () => {
  for (const value of [
    null,
    0,
    -0,
    true,
    "é😀\ud800",
    {
      z: undefined,
      updatedAt: "receipt",
      "10": "ten",
      "2": "two",
      "01": "not an index",
      a: [undefined, null, { b: 2, a: 1 }],
    },
    {
      sources: [
        {
          retrievedAt: "receipt",
          date: "2024-09-08",
          url: "https://example.org",
        },
      ],
      array: new Array(2),
    },
  ])
    expect(c.canonicalJSON(value)).toBe(JSON.stringify(c.canonical(value)));
  expect(() => c.canonicalJSON({ value: Infinity })).toThrow(
    "NONFINITE_CONTENT",
  );
});

test("UTF-8 budgeting matches TextEncoder for ASCII, astral, combining and lone surrogate JSON", () => {
  for (const value of [
    null,
    1,
    "plain",
    "é",
    "漢字",
    "😀",
    "e\u0301",
    "\ud800",
    "\udfff",
    { text: "x😀é漢\ud800" },
  ])
    expect(bytes(value)).toBe(
      new TextEncoder().encode(JSON.stringify(value)).length,
    );
});
