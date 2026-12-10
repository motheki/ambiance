import { afterEach, beforeEach, describe, expect, test, vi, setSystemTime } from "bun:test";
import { convexTest } from "convex-test";
import { convexModules } from "../modules";
import schema from "../../../convex/schema";
import { api, internal } from "../../../convex/_generated/api";
import { runRefresh } from "../../../convex/nflverse/refresh_runner";
import { nflSeason, DEFAULT_PLAYERS } from "../../fixtures/nfl-season";
import { packJson } from "../../../convex/pack";
import { seasonCatalog } from "../../../convex/read";
import { playerSeasons } from "../../../convex/nflverse/profile_read";
import { identities } from "../../../convex/nflverse/model_identity";
import {
  PROFILE_VERSION,
  unpackRow,
  type ProfileKind,
} from "../../../convex/nflverse/profile_rows";

// Node-only acquisition is never loaded by these tests.
const modules = convexModules(["cfb/acquire.ts", "cfb/ingest.ts"]);
const makeTest = () => convexTest(schema, modules);
type Test = ReturnType<typeof makeTest>;
type Players = Parameters<typeof nflSeason>[1];
const PLAYERS = [
  ...DEFAULT_PLAYERS,
  { id: "00-0000004", name: "Volume Passer", yards: 250, attempts: 60 },
];
async function publish(t: Test, season: number, players: Players = PLAYERS) {
  const result = await runRefresh(
    { runMutation: t.mutation as never, runQuery: t.query as never },
    season,
    async () => nflSeason(season, players),
    { retention: { currentSeason: 2026, completedSeasons: 2 } },
  );
  return result.generation!;
}
const build = (t: Test, season: number, options: { dryRun?: boolean; force?: boolean } = {}) =>
  t.action(internal.nflverse.profiles.buildSeason, { season, ...options });
const marks = (t: Test) =>
  t.run(async (ctx) =>
    ((await ctx.db.query("footballCatalog").first())?.seasons ?? []).map((row) => [
      row.season,
      row.profiles ?? null,
    ]),
  );
const stored = (t: Test, season: number) =>
  t.run(async (ctx) =>
    (await ctx.db.query("footballProfiles").collect())
      .filter((doc) => doc.season === season)
      .map((doc) => `${doc.kind}:${doc.entityId}`)
      .sort(),
  );
/** Every answer the rows can serve, as the pages ask for them. */
async function answers(t: Test) {
  const out: Record<string, unknown> = {};
  for (const id of ["00-0000001", "00-0000003", "00-0000004", "00-0000099"])
    for (const season of [undefined, 2024, 2025, 2023])
      out[`player ${id} ${season}`] = await t.query(api.football.playerProfile, { id, season });
  for (const id of ["12", "BUF", "historical-2024-XYZ"])
    for (const season of [undefined, 2024, 2025])
      out[`team ${id} ${season}`] = await t.query(api.football.teamProfile, { id, season });
  for (const season of [2023, 2024, 2025])
    out[`teams ${season}`] = await t.query(api.football.teams, { season });
  for (const season of [undefined, 2024, 2023])
    for (const kind of ["games", "teams"] as const)
      out[`directory ${kind} ${season}`] = await t.query(api.football.directory, { season, kind });
  out.dataset = await t.query(api.football.dataset, { season: 2024 });
  out.snapshot = await t.query(api.football.snapshot, {});
  return out;
}

beforeEach(() => {
  vi.useFakeTimers();
  setSystemTime(new Date("2026-11-20T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("profile rows", () => {
  test("answers are the same from rows, from snapshots and from a mix of both", async () => {
    const t = makeTest();
    await publish(t, 2024);
    await publish(t, 2025, PLAYERS.slice(0, 2));
    const live = await answers(t);
    // The fixture really exercises the answers being compared.
    const veteran = live["player 00-0000001 2024"] as { seasons: number[]; gameStats: unknown[] };
    expect(veteran.seasons).toEqual([2025, 2024]);
    expect(veteran.gameStats).toHaveLength(2);
    expect((live["player 00-0000004 2025"] as { seasons: number[] }).seasons).toEqual([2024]);
    expect(live["player 00-0000099 undefined"]).toBeNull();
    expect((live["team 12 2024"] as { players: unknown[] }).players).toHaveLength(4);
    expect((live["team 12 2024"] as { games: unknown[] }).games).toHaveLength(2);
    expect(live["teams 2025"]).toHaveLength(2);
    expect(live["teams 2023"]).toEqual([]);

    expect(await build(t, 2024)).toMatchObject({ outcome: "built", removed: 0 });
    expect(await marks(t)).toEqual([
      [2025, null],
      [2024, PROFILE_VERSION],
    ]);
    expect(await answers(t)).toEqual(live);
    expect(await build(t, 2025)).toMatchObject({ outcome: "built" });
    expect(await answers(t)).toEqual(live);
    // The typeahead index narrows the seasons a mixed read opens; it changes nothing.
    for (const season of [2024, 2025])
      await t.action(internal.search.sync.syncSeason, { league: "nfl", season });
    expect(await answers(t)).toEqual(live);
    expect(await stored(t, 2025)).toEqual([
      "digest:",
      "league:",
      "player:00-0000001",
      "player:00-0000002",
      "playerGames:00-0000001",
      "playerGames:00-0000002",
      "slate:",
      "state:",
      "team:12",
      "team:2",
      "teamGames:12",
      "teamGames:2",
    ]);
  });

  test("built answers come from the rows", async () => {
    const t = makeTest();
    await publish(t, 2025);
    await build(t, 2025);
    const rename = (kind: ProfileKind, entityId: string, edit: (row: never) => unknown) =>
      t.run(async (ctx) => {
        const doc = (await ctx.db
          .query("footballProfiles")
          .withIndex("by_entity", (q) =>
            q.eq("kind", kind).eq("entityId", entityId).eq("season", 2025),
          )
          .unique())!;
        await ctx.db.patch("footballProfiles", doc._id, {
          packed: packJson(edit(unpackRow(doc) as never)),
        });
      });
    await rename("player", "00-0000001", (row: { player: object }) => ({
      ...row,
      player: { ...row.player, name: "Stored Quarterback" },
    }));
    await rename("league", "", (row: { teams: object[] }) => ({ teams: row.teams.slice(0, 1) }));
    const profile = await t.query(api.football.playerProfile, { id: "00-0000001" });
    expect(profile!.player.name).toBe("Stored Quarterback");
    expect(await t.query(api.football.teams, { season: 2025 })).toHaveLength(1);
    // A profile of a built season opens no snapshot content but the roster's.
    const read = await t.run(async (ctx) => {
      const tables: string[] = [];
      const db = new Proxy(ctx.db, {
        get(target, key) {
          const value = Reflect.get(target, key, target);
          if (key !== "query") return value;
          return (table: string) => {
            tables.push(table);
            return (value as (table: string) => unknown).call(target, table);
          };
        },
      });
      const reader = { ...ctx, db } as never;
      const rows = await playerSeasons(reader, await seasonCatalog(reader), "00-0000001");
      await rows[0].games();
      return tables;
    });
    expect(read).toContain("footballProfiles");
    expect(read).not.toContain("footballContent");
    expect(read).not.toContain("searchEntries");
  });

  test("a rebuild writes only what changed and removes what is gone", async () => {
    const t = makeTest();
    await publish(t, 2025);
    const first = await build(t, 2025);
    expect(first).toMatchObject({ outcome: "built", rows: 13, written: 13, removed: 0 });
    expect(await build(t, 2025)).toMatchObject({ outcome: "current", written: 0 });
    expect(await build(t, 2025, { dryRun: true, force: true })).toMatchObject({
      outcome: "planned",
      written: 13,
    });
    expect(await build(t, 2025, { force: true })).toMatchObject({ outcome: "built", written: 13 });

    // A republication drops the mark at once: readers are back on the snapshot.
    await publish(t, 2025, [
      { ...PLAYERS[0], yards: 350 },
      PLAYERS[1],
      { id: "00-0000007", name: "New Passer", yards: 100, attempts: 20 },
    ]);
    expect(await marks(t)).toEqual([[2025, null]]);
    const live = await answers(t);
    expect(
      (live["player 00-0000001 undefined"] as { player: { passingYards: number } }).player
        .passingYards,
    ).toBe(700);
    expect(live["player 00-0000004 undefined"]).toBeNull();
    const planned = await build(t, 2025, { dryRun: true });
    expect(planned).toMatchObject({ outcome: "planned", rows: 12 });
    expect(await marks(t)).toEqual([[2025, null]]);
    const second = await build(t, 2025);
    // Two players left (the one without a line had no game row); the other
    // quarterback, the slate, the league and Buffalo are untouched.
    expect(second).toMatchObject({ outcome: "built", rows: 12, removed: 3 });
    expect(second.written).toBeLessThan(second.rows);
    expect(second.written).toBe(planned.written);
    expect(await stored(t, 2025)).not.toContain("player:00-0000004");
    expect(await stored(t, 2025)).toContain("playerGames:00-0000007");
    expect(await marks(t)).toEqual([[2025, PROFILE_VERSION]]);
    expect(await answers(t)).toEqual(live);
  });

  test("an interrupted build leaves readers on the snapshot and is redone in full", async () => {
    const t = makeTest();
    const generation = await publish(t, 2025);
    await build(t, 2025);
    const replaced = await publish(t, 2025, [
      ...PLAYERS.slice(0, 2),
      { id: "00-0000009", name: "Brief Passer" },
    ]);
    const interrupted = await answers(t);
    // The build of the new snapshot stops after adding the new player's row,
    // which no digest lists yet.
    const second = { season: 2025, generation: replaced };
    expect(
      await t.mutation(internal.nflverse.profiles.begin, { ...second, adding: ["p00-0000009"] }),
    ).toBe(true);
    expect(
      await t.mutation(internal.nflverse.profiles.put, {
        ...second,
        rows: [{ kind: "player", entityId: "00-0000009", packed: packJson({}) }],
        removed: [],
      }),
    ).toBe(true);
    expect(await marks(t)).toEqual([[2025, null]]);
    expect(await answers(t)).toEqual(interrupted);
    // The season is published again without that player before any build ends.
    expect(await publish(t, 2025, PLAYERS.slice(0, 2))).not.toBe(replaced);
    const live = await answers(t);
    const redone = await build(t, 2025);
    // Every row is written again, and the stray one goes with the three the
    // first snapshot had and this one does not.
    expect(redone).toMatchObject({ outcome: "built", rows: 10, written: 10, removed: 4 });
    expect(await stored(t, 2025)).not.toContain("player:00-0000009");
    expect(await t.query(api.football.playerProfile, { id: "00-0000009" })).toBeNull();
    expect(await answers(t)).toEqual(live);

    // Nothing of a replaced snapshot can be written or marked.
    const at = { season: 2025, generation };
    expect(await t.mutation(internal.nflverse.profiles.begin, { ...at, adding: [] })).toBe(false);
    expect(await t.mutation(internal.nflverse.profiles.put, { ...at, rows: [], removed: [] })).toBe(
      false,
    );
    expect(await t.mutation(internal.nflverse.profiles.finish, at)).toBe(false);
    expect(await t.query(internal.nflverse.profiles.plan, at)).toBeNull();
    expect(await build(t, 1990)).toMatchObject({ outcome: "missing" });
  });

  test("repairing the catalog keeps the marks of seasons that did not move", async () => {
    const t = makeTest();
    await publish(t, 2024);
    await publish(t, 2025);
    await build(t, 2024);
    await build(t, 2025);
    await publish(t, 2025, PLAYERS.slice(0, 2));
    await t.mutation(internal.nflverse.storage.rebuildCatalog, {});
    expect(await marks(t)).toEqual([
      [2025, null],
      [2024, PROFILE_VERSION],
    ]);
  });
});

test("no alias has the shape of a native player id", () => {
  // playerProfile answers "no such player" for a native id without scanning
  // every season's aliases; that holds only while no alias can look like one.
  const { aliases } = identities([
    {
      gsis_id: "00-0000001",
      espn_id: "123",
      pfr_id: "TestQu00",
      gsis_it_id: "45678",
      esb_id: "TES123456",
    },
    { gsis_id: "TES654321", pfr_id: "OthePl00", espn_id: "124" },
    { pfr_id: "ThirPl00", gsis_it_id: "45679" },
  ] as never);
  expect(aliases.length).toBeGreaterThan(5);
  for (const { alias } of aliases)
    expect(alias).not.toMatch(/^(?:(?:00|0s)-\d{7}|roster-[a-f0-9]{20})$/);
});
