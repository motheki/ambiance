import { afterEach, beforeEach, describe, expect, test, vi, setSystemTime } from "bun:test";
import { convexTest } from "convex-test";
import { convexModules } from "../modules";
import schema from "../../../convex/schema";
import { api, internal } from "../../../convex/_generated/api";
import { runRefresh } from "../../../convex/nflverse/refresh_runner";
import { nflSeason, DEFAULT_PLAYERS } from "../../fixtures/nfl-season";
import { ranked, storedLeaderMetrics } from "../../../convex/nflverse/leaders";
import { storeLeaders, storePeers } from "../../../convex/nflverse/derived";
import { applyShards } from "../../../convex/search/sync";
import { packJson } from "../../../convex/pack";
import { MAX_SEASONS } from "../../../convex/native";
import { answer } from "../../../convex/questions";

// Node-only acquisition is never loaded by these tests.
const modules = convexModules(["cfb/acquire.ts", "cfb/ingest.ts"]);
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
  vi.useFakeTimers();
  setSystemTime(new Date("2026-11-20T12:00:00Z"));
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

describe("season catalog", () => {
  const listed = (t: Test) =>
    t.run(async (ctx) => (await ctx.db.query("footballCatalog").first())?.seasons ?? null);

  test("lists seasons newest first whatever order they were published in", async () => {
    const t = makeTest();
    // The newer season first, then an older one, then the newer one again.
    const newer = await publish(t, 2025);
    const older = await publish(t, 2024);
    expect(await listed(t)).toEqual([
      { season: 2025, active: newer },
      { season: 2024, active: older },
    ]);
    expect(await t.query(api.football.seasons, {})).toEqual([2025, 2024]);
    const again = await publish(t, 2025, PLAYERS.slice(0, 2));
    expect(again).not.toBe(newer);
    expect(await listed(t)).toEqual([
      { season: 2025, active: again },
      { season: 2024, active: older },
    ]);
    // Read through the catalog, an omitted season is the newest one.
    expect((await t.query(api.football.leaders, {}))?.season).toBe(2025);
  });

  test("a catalog listing more seasons than supported is refused, not truncated", async () => {
    const t = makeTest();
    const generation = await publish(t, 2025);
    await t.run(async (ctx) => {
      const catalog = (await ctx.db.query("footballCatalog").first())!;
      await ctx.db.patch("footballCatalog", catalog._id, {
        seasons: Array.from({ length: MAX_SEASONS + 1 }, (_, i) => ({
          season: 2025 - i,
          active: generation,
        })),
      });
    });
    await expect(t.query(api.football.seasons, {})).rejects.toThrow("SEASON_LIMIT");
  });
});

describe("views built after a publication", () => {
  type Handler = { _handler: (ctx: unknown, args: unknown) => Promise<unknown> };
  const call = (fn: unknown, ctx: unknown, args: unknown) => (fn as Handler)._handler(ctx, args);

  // Cleanup rewrites a season's control document (its byte accounting) in every
  // batch after a publication. A writer that read the document conflicted with
  // each of those writes and failed once its retries ran out, leaving the search
  // index and the leaderboards on the replaced snapshot.
  test("their writers never read the control document cleanup rewrites", async () => {
    const t = makeTest();
    const generation = await publish(t);
    const tables = await t.run(async (ctx) => {
      const read: string[] = [];
      const db = new Proxy(ctx.db, {
        get(target, key) {
          const value = Reflect.get(target, key, target);
          if (key !== "query" && key !== "get") return value;
          return (...args: unknown[]) => {
            if (key === "query" || args.length > 1) read.push(String(args[0]));
            return (value as (...args: unknown[]) => unknown).apply(target, args);
          };
        },
      });
      const at = { season: 2025, generation };
      const writer = { ...ctx, db };
      expect(await call(storeLeaders, writer, { ...at, tables: [] })).toBe(true);
      expect(await call(storePeers, writer, { ...at, groups: [] })).toBe(true);
      expect(await call(applyShards, writer, { ...at, league: "nfl", shards: [] })).toMatchObject({
        stale: false,
      });
      return read;
    });
    expect(tables).toContain("footballCatalog");
    expect(tables).not.toContain("footballSeasons");
  });

  test("a deployment with no catalog is still fenced, by the control document", async () => {
    const t = makeTest();
    const first = await publish(t);
    const second = await publish(t, 2025, PLAYERS.slice(0, 2));
    await t.run(async (ctx) => {
      for (const doc of await ctx.db.query("footballCatalog").collect())
        await ctx.db.delete("footballCatalog", doc._id);
    });
    const write = (generation: typeof first) =>
      t.mutation(internal.nflverse.derived.storePeers, { season: 2025, generation, groups: [] });
    expect(await write(first)).toBe(false);
    expect(await write(second)).toBe(true);
    expect(
      await t.mutation(internal.search.sync.applyShards, {
        league: "nfl",
        season: 2025,
        generation: first,
        shards: [],
      }),
    ).toMatchObject({ stale: true });
  });
});

describe("NFL leaders", () => {
  test("headline leaders rank totals and list only qualified rates", async () => {
    const t = makeTest();
    await publish(t);
    const live = (await t.query(api.football.leaders, { season: 2025 }))!;
    expect(live.seasonType).toBe("REG");
    const passing = live.categories.find((c) => c.key === "passingYards")!;
    expect(passing).toMatchObject({
      label: "Passing yards",
      format: "int",
      minimum: null,
    });
    expect(passing.rows.map((r) => [r.rank, r.name, r.value])).toEqual([
      [1, "Test Quarterback", 600],
      [1, "Tied Passer", 600],
      [3, "Volume Passer", 500],
      [4, "Other Quarterback", 400],
    ]);
    expect(passing.rows[0]).toMatchObject({
      position: "QB",
      team: "KC",
      teamId: "12",
      games: 2,
    });
    const completion = live.categories.find((c) => c.key === "completionPercentage")!;
    expect(completion).toMatchObject({
      format: "pct1",
      minimum: "100 attempts",
    });
    expect(completion.rows.map((r) => r.name)).toEqual(["Volume Passer"]);
    // Precomputed rows are identical to the live computation.
    const built = await t.action(internal.nflverse.derived.buildSeason, {
      season: 2025,
    });
    expect(built).toMatchObject({ outcome: "built" });
    expect(await t.query(api.football.leaders, { season: 2025 })).toEqual(live);
    const stored = await t.run((ctx) => ctx.db.query("footballLeaders").collect());
    expect(stored.map((s) => s.seasonType).sort()).toEqual([2, 3]);
    // Each season type's leaderboards rest as one packed value.
    expect(stored.every((s) => s.packed instanceof ArrayBuffer)).toBe(true);
    // Subsets, limits and postseason.
    const top = (await t.query(api.football.leaders, {
      season: 2025,
      keys: ["passingYards"],
      limit: 1,
    }))!;
    expect(top.categories).toHaveLength(1);
    expect(top.categories[0].rows).toHaveLength(1);
    const post = (await t.query(api.football.leaders, {
      season: 2025,
      seasonType: "POST",
    }))!;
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
    expect(snapshot).toMatchObject({
      season: 2025,
      seasonType: "REG",
      week: 2,
    });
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

describe("question fast path", () => {
  const questions = [
    "Who had the most passing yards in 2025?",
    "Top 3 passing yards in 2025",
    "Top 2 completion percentage 2025",
    "most passing yards",
    "most rushing yards in 2025",
    "most rushing yards",
    "Who had the most passing yards in 2024?",
    "fewest passing yards in 2025",
    "Test Quarterback passing yards 2025",
  ];
  const run = async (
    t: Test,
    question: string,
    season: number | undefined,
    precomputed: boolean,
  ) => {
    try {
      return await t.run((ctx) => answer(ctx as never, question, season, { precomputed }));
    } catch (error) {
      return { error: (error as { code?: string }).code ?? String(error) };
    }
  };
  test("precomputed leaderboards answer exactly like the full computation", async () => {
    const t = makeTest();
    await publish(t, 2024);
    await publish(t, 2025);
    for (const season of [2024, 2025])
      await t.action(internal.nflverse.derived.buildSeason, { season });
    for (const question of questions)
      for (const season of [undefined, 2025]) {
        const fast = await run(t, question, season, true);
        const slow = await run(t, question, season, false);
        expect(fast, `${question} @ ${season}`).toEqual(slow);
      }
    const leaderboard = await t.query(api.questions.ask, {
      question: questions[1],
    });
    expect(leaderboard.rows.map((r) => r.name)).toEqual([
      "Test Quarterback",
      "Tied Passer",
      "Volume Passer",
    ]);
    // The answer really comes from the stored rows (not a recomputation).
    await t.run(async (ctx) => {
      const doc = (await ctx.db.query("footballLeaders").collect()).find(
        (d) => d.season === 2025 && d.seasonType === 2,
      )!;
      await ctx.db.patch(doc._id, {
        packed: packJson(
          storedLeaderMetrics(doc).map((m) =>
            m.key === "passingYards"
              ? {
                  ...m,
                  rows: m.rows.map((r) => ({ ...r, name: `Stored ${r.name}` })),
                }
              : m,
          ),
        ),
      });
    });
    const marked = await t.query(api.questions.ask, { question: questions[1] });
    expect(marked.rows[0].name).toBe("Stored Test Quarterback");
  });
});

describe("profiles and peers", () => {
  test("precomputed peers equal the live distributions", async () => {
    const t = makeTest();
    await publish(t);
    const live = await t.query(api.football.positionPeers, {
      season: 2025,
      group: "QB",
    });
    expect(live!.players).toBe(4);
    await t.action(internal.nflverse.derived.buildSeason, { season: 2025 });
    const stored = await t.run((ctx) => ctx.db.query("footballPeers").collect());
    expect(stored.map((p) => p.group).sort()).toEqual(
      ["DB", "DL", "K", "LB", "P", "QB", "RB", "TE", "WR"].sort(),
    );
    expect(await t.query(api.football.positionPeers, { season: 2025, group: "QB" })).toEqual(live);
    expect(await t.query(api.football.positionPeers, { season: 2025, group: "XX" })).toBeNull();
  });

  test("profiles read only indexed seasons and match the full hydration", async () => {
    const t = makeTest();
    await publish(t, 2024);
    await publish(t, 2025, PLAYERS.slice(0, 2));
    const before = {
      player: await t.query(api.football.playerProfile, { id: "00-0000004" }),
      recent: await t.query(api.football.playerProfile, {
        id: "00-0000001",
        season: 2024,
      }),
      team: await t.query(api.football.teamProfile, { id: "12" }),
    };
    expect(before.player!.seasons).toEqual([2024]);
    expect(before.recent!.seasons).toEqual([2025, 2024]);
    for (const season of [2024, 2025])
      await t.action(internal.search.sync.syncSeason, {
        league: "nfl",
        season,
      });
    expect(await t.query(api.football.playerProfile, { id: "00-0000004" })).toEqual(before.player);
    expect(
      await t.query(api.football.playerProfile, {
        id: "00-0000001",
        season: 2024,
      }),
    ).toEqual(before.recent);
    expect(await t.query(api.football.teamProfile, { id: "12" })).toEqual(before.team);
    expect(await t.query(api.football.playerProfile, { id: "00-0000099" })).toBeNull();
  });
});
