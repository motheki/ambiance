/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { runRefresh } from "../nflverse/refresh_runner";
import { modelPoll, modelSeason } from "../cfb/model";
import { publishModel } from "../cfb/publish";
import { cfbFixture, rankingsPage } from "../../__tests__/fixtures/cfb-season";
import { nflSeason, DEFAULT_PLAYERS } from "../../__tests__/fixtures/nfl-season";
import {
  allowedImage,
  deriveEntry,
  matchClass,
  production,
  rankCandidates,
  type Candidate,
  type Contribution,
} from "./model";
import { normalizeSearchText, parseSuggestParams } from "../../src/lib/football/search";

const modules = import.meta.glob([
  "/convex/**/*.ts",
  "/convex/_generated/*.js",
  "!/convex/**/*.test.ts",
  "!/convex/cfb/acquire.ts",
  "!/convex/cfb/ingest.ts",
]);
const makeTest = () => convexTest(schema, modules);
type Test = ReturnType<typeof makeTest>;
const retention = { retention: { currentSeason: 2026, completedSeasons: 2 } };

async function publishNfl(t: Test, season: number, players = DEFAULT_PLAYERS) {
  const result = await runRefresh(
    {
      runMutation: t.mutation as never,
      runQuery: t.query as never,
    },
    season,
    async () => nflSeason(season, players),
    retention,
  );
  expect(result.outcome).toBe("published");
}
const sync = (t: Test, league: "nfl" | "college", season: number) =>
  t.action(internal.search.sync.syncSeason, { league, season });
const suggest = (t: Test, q: string, league: "all" | "nfl" | "college" = "all", limit = 8) =>
  t.query(api.search.suggest, { q, league, limit });
const tableCount = (t: Test, table: "searchEntries" | "searchKeys" | "searchMembers") =>
  t.run(async (ctx) => (await ctx.db.query(table).collect()).length);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

const season = (s: number, overrides: Partial<Contribution> = {}): Contribution => ({
  season: s,
  name: "Josh Allen",
  aliases: [],
  team: "Buffalo Bills",
  group: "QB",
  level: null,
  image: null,
  games: 17,
  production: 300,
  ...overrides,
});

describe("model", () => {
  test("normalization folds case, diacritics and punctuation", () => {
    expect(normalizeSearchText("  A.J. Brown ")).toBe("aj brown");
    expect(normalizeSearchText("Ja'Marr Chase")).toBe("jamarr chase");
    expect(normalizeSearchText("Zoë  Müller-Smith")).toBe("zoe muller smith");
  });

  test("an entry is derived from its latest season and spans its career", () => {
    const entry = deriveEntry("nfl", "player", [
      season(2026, { image: null }),
      season(2018, {
        team: "Wyoming",
        image: "https://a.espncdn.com/i/headshots/nfl/1.png",
      }),
    ]);
    expect(entry).toMatchObject({
      name: "Josh Allen",
      detail: "QB · Buffalo Bills · 2018–2026",
      image: "https://a.espncdn.com/i/headshots/nfl/1.png",
      first: 2018,
      last: 2026,
      keys: ["jo", "al"],
    });
    const team = deriveEntry("college", "team", [
      season(2025, {
        name: "Ohio State",
        aliases: ["Ohio State Buckeyes", "OSU"],
        group: "Big Ten",
        level: "FBS",
        team: null,
      }),
    ]);
    expect(team.detail).toBe("Big Ten · FBS");
    expect(team.aliases).toEqual(["ohio state", "ohio state buckeyes", "osu"]);
    expect(team.score).toBeGreaterThan(entryScore(deriveEntry("nfl", "player", [season(2026)])));
  });

  test("franchise names from every season are aliases", () => {
    const raiders = deriveEntry("nfl", "team", [
      season(1980, {
        name: "Oakland Raiders",
        aliases: ["OAK"],
        group: null,
        team: null,
      }),
      season(2025, {
        name: "Las Vegas Raiders",
        aliases: ["LV"],
        group: "AFC West",
        team: null,
      }),
    ]);
    expect(raiders.name).toBe("Las Vegas Raiders");
    expect(raiders.detail).toBe("AFC West · 1980–2025");
    expect(matchClass("oakland", raiders.aliases)).toBe(1);
    expect(matchClass("raid", raiders.aliases)).toBe(2);
  });

  test("matches rank exact, then prefix, then word prefix, then prominence", () => {
    const candidate = (name: string, score: number): Candidate => ({
      league: "nfl",
      kind: "player",
      entityId: name,
      name,
      aliases: [normalizeSearchText(name)],
      detail: "",
      image: null,
      score,
    });
    const ranked = rankCandidates(
      "tom",
      [
        candidate("Brady Tom", 9000),
        candidate("Tommy Lee", 100),
        candidate("Tom", 1),
        candidate("Tom Brady", 5000),
        candidate("Atom Ant", 99999),
      ],
      10,
    );
    expect(ranked.map((s) => s.name)).toEqual(["Tom", "Tom Brady", "Tommy Lee", "Brady Tom"]);
    expect(ranked[1].href).toBe("/nfl/players/Tom%20Brady");
  });

  test("only optimizable image hosts survive", () => {
    expect(allowedImage("https://a.espncdn.com/i/teamlogos/ncaa/500/1.png")).not.toBeNull();
    expect(allowedImage("https://static.www.nfl.com/image/upload/x")).not.toBeNull();
    expect(allowedImage("http://a.espncdn.com/i/teamlogos/ncaa/500/1.png")).toBeNull();
    expect(allowedImage("https://evil.example/i/teamlogos/ncaa/1.png")).toBeNull();
    expect(allowedImage("not a url")).toBeNull();
    expect(production({ passingYards: 250, rushingYards: 10 })).toBe(11);
    expect(production({})).toBe(0);
  });

  test("route parameters are validated", () => {
    expect(parseSuggestParams(new URLSearchParams("q=%20Tom%20%20Brady&limit=5"))).toEqual({
      q: "Tom Brady",
      league: "all",
      limit: 5,
    });
    for (const bad of [
      "q=a&q=b",
      "league=nba",
      "limit=0",
      "limit=13",
      "limit=1.5",
      "other=1",
      `q=${"x".repeat(65)}`,
    ])
      expect(() => parseSuggestParams(new URLSearchParams(bad))).toThrow();
  });
});
const entryScore = (entry: { score: number }) => entry.score;

describe("NFL index", () => {
  test("syncs every season, answers across seasons and is idempotent", async () => {
    const t = makeTest();
    await publishNfl(t, 2024);
    await publishNfl(t, 2025);
    const first = await sync(t, "nfl", 2024);
    expect(first).toMatchObject({ outcome: "synced", players: 3, teams: 2 });
    expect(first.counts.inserted).toBe(5);
    await sync(t, "nfl", 2025);
    const [hit] = await suggest(t, "test q");
    expect(hit).toMatchObject({
      league: "nfl",
      kind: "player",
      id: "00-0000001",
      name: "Test Quarterback",
      detail: "QB · Kansas City Chiefs · 2024–2025",
      href: "/nfl/players/00-0000001",
    });
    // A team outranks players for the same match class.
    const teams = await suggest(t, "kansas", "nfl");
    expect(teams[0]).toMatchObject({
      kind: "team",
      name: "Kansas City Chiefs",
    });
    expect(teams[0].href).toMatch(/^\/nfl\/teams\//);
    // Short queries and other leagues return nothing.
    expect(await suggest(t, "t")).toEqual([]);
    expect(await suggest(t, "test", "college")).toEqual([]);
    const entries = await tableCount(t, "searchEntries");
    const keys = await tableCount(t, "searchKeys");
    const again = await sync(t, "nfl", 2025);
    expect(again.counts).toEqual({
      inserted: 0,
      updated: 0,
      unchanged: 5,
      retired: 0,
      deleted: 0,
    });
    expect(await tableCount(t, "searchEntries")).toBe(entries);
    expect(await tableCount(t, "searchKeys")).toBe(keys);
  });

  test("a republished season retires departed players and deletes orphans", async () => {
    const t = makeTest();
    await publishNfl(t, 2024);
    await sync(t, "nfl", 2024);
    await publishNfl(t, 2025);
    await sync(t, "nfl", 2025);
    // 2025 is republished without the unobserved player, plus a newcomer.
    await publishNfl(t, 2025, [
      ...DEFAULT_PLAYERS.slice(0, 2),
      {
        id: "00-0000009",
        name: "Newcomer Quarterback",
        yards: 50,
        attempts: 10,
      },
    ]);
    const result = await sync(t, "nfl", 2025);
    expect(result.counts).toMatchObject({
      inserted: 1,
      retired: 1,
      deleted: 0,
    });
    const [unobserved] = await suggest(t, "unobserved");
    expect(unobserved.detail).toBe("QB · Kansas City Chiefs · 2024");
    expect((await suggest(t, "newcomer"))[0].name).toBe("Newcomer Quarterback");
    // Republish 2025 without the newcomer: its only season is gone.
    await publishNfl(t, 2025, DEFAULT_PLAYERS.slice(0, 2));
    const removed = await sync(t, "nfl", 2025);
    expect(removed.counts).toMatchObject({ deleted: 1 });
    expect(await suggest(t, "newcomer")).toEqual([]);
    const orphanKeys = await t.run(async (ctx) =>
      (await ctx.db.query("searchKeys").collect()).filter((k) => k.name.startsWith("Newcomer")),
    );
    expect(orphanKeys).toEqual([]);
  });

  test("retiring members counts toward each transaction's bound", async () => {
    const t = makeTest();
    await publishNfl(t, 2025);
    await sync(t, "nfl", 2025);
    // Republished with nobody: every shard is empty, but the shards that held
    // members must still be split by the members they retire.
    const prior = await t.query(internal.search.sync.memberCounts, {
      league: "nfl",
      season: 2025,
    });
    expect(prior.reduce((a, b) => a + b, 0)).toBe(5);
    await t.run(async (ctx) => {
      // Inflate the recorded membership so one shard alone exceeds the bound.
      const row = (await ctx.db.query("searchMembers").collect())[0];
      await ctx.db.patch("searchMembers", row._id, {
        members: [
          ...row.members,
          ...Array.from({ length: 80 }, (_, i) => `player|00-99${String(i).padStart(5, "0")}`),
        ],
      });
    });
    const plan = await t.action(internal.search.sync.syncSeason, {
      league: "nfl",
      season: 2025,
      dryRun: true,
    });
    // The inflated shard gets a transaction of its own; the rest are grouped.
    expect(plan.transactions).toBeGreaterThanOrEqual(2);
  });

  test("a superseded generation cannot write", async () => {
    const t = makeTest();
    await publishNfl(t, 2024);
    const applied = await t.mutation(internal.search.sync.applyShards, {
      league: "nfl",
      season: 2024,
      generation: "not-the-active-generation",
      shards: [{ shard: 0, entities: [] }],
    });
    expect(applied.stale).toBe(true);
    expect(await sync(t, "nfl", 1999)).toMatchObject({ outcome: "missing" });
    const plan = await t.action(internal.search.sync.syncSeason, {
      league: "nfl",
      season: 2024,
      dryRun: true,
    });
    expect(plan).toMatchObject({ outcome: "planned", entities: 5 });
    expect(await tableCount(t, "searchEntries")).toBe(0);
  });
});

describe("suggest", () => {
  /** Writes an entry and its prefix keys directly, bypassing a published season. */
  async function seed(t: Test, id: string, seasons: Contribution[]) {
    const d = deriveEntry("nfl", "player", seasons);
    await t.run(async (ctx) => {
      const display = {
        name: d.name,
        aliases: d.aliases,
        detail: d.detail,
        image: d.image,
        score: d.score,
      };
      const entry = await ctx.db.insert("searchEntries", {
        league: "nfl",
        kind: "player",
        entityId: id,
        ...display,
        text: d.text,
        first: d.first,
        last: d.last,
        seasons,
        version: 1,
      });
      for (const key of d.keys)
        await ctx.db.insert("searchKeys", {
          league: "nfl",
          key,
          entry,
          kind: "player",
          entityId: id,
          ...display,
        });
    });
  }

  test("an old player behind crowded prefixes is found by full name", async () => {
    const t = makeTest();
    // Prominent modern players fill both prefix scans ("te", "br").
    for (let i = 0; i < 110; i++)
      await seed(t, `00-te${i}`, [
        season(2025, {
          name: `Ted${i} Brook${i}`,
          production: 5000,
          games: 200,
        }),
      ]);
    // Other entries sharing the surname compete for the full-text rows.
    for (let i = 0; i < 20; i++)
      await seed(t, `roster-b${i}`, [
        season(1966, { name: `Charlie${i} Bradshaw`, production: 0 }),
      ]);
    // A pre-1999 roster observation: one season, one entity.
    await seed(t, "roster-terry", [
      season(1975, {
        name: "Terry Bradshaw",
        team: "Pittsburgh Steelers",
        production: 90,
      }),
    ]);
    for (const q of ["Terry Bradshaw", "terry brad", "terry bradshaw "]) {
      const found = await suggest(t, q, "nfl");
      expect(found[0], q).toMatchObject({
        id: "roster-terry",
        name: "Terry Bradshaw",
      });
    }
  });
});

describe("college index", () => {
  test("publication schedules the sync; teams and players become suggestions", async () => {
    const t = makeTest();
    const model = modelSeason(cfbFixture({ poll: modelPoll(rankingsPage) }));
    await publishModel({ runMutation: t.mutation as never }, model, false);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [alpha] = await suggest(t, "alpha", "college");
    expect(alpha).toMatchObject({
      league: "college",
      kind: "team",
      id: "1",
      name: "Alpha",
      detail: "Big Test · FBS",
      href: "/college/teams/1",
    });
    const status = await t.query(internal.search.sync.status, {
      league: "college",
      season: 2025,
    });
    expect(status.members).toBe(model.teams.length + model.players.length);
    const player = model.players.find((p) => p.games > 0)!;
    const found = await suggest(t, player.name, "college", 12);
    expect(found.some((s) => s.kind === "player" && s.id === player.playerId)).toBe(true);
  });
});
