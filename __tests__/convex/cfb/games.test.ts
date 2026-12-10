import { afterEach, beforeEach, describe, expect, test, vi, setSystemTime } from "bun:test";
import { convexTest } from "convex-test";
import { convexModules } from "../modules";
import schema from "../../../convex/schema";
import { api } from "../../../convex/_generated/api";
import {
  cfbFixture,
  playerBoxRows,
  rankingsPage,
  schedule,
  teamBox,
  toColumns,
} from "../../fixtures/cfb-season";
import {
  aggregatePlayerBox,
  cfbProduction,
  modelPoll,
  modelSeason,
} from "../../../convex/cfb/model";
import { publishModel } from "../../../convex/cfb/publish";

// Node-only acquisition is never loaded by these tests.
const modules = convexModules(["cfb/acquire.ts", "cfb/ingest.ts"]);
const makeTest = () => convexTest(schema, modules);
type Test = ReturnType<typeof makeTest>;
const season = (overrides: Parameters<typeof cfbFixture>[0] = {}) =>
  modelSeason(cfbFixture({ poll: modelPoll(rankingsPage), ...overrides }));
// Week numbers make the scoreboard meaningful: one week per kickoff weekend.
const weekly: Record<string, unknown>[] = schedule.map((row, i) => ({
  ...row,
  week: row.season_type === "postseason" ? 1 : i,
}));
const publish = (t: Test, model = season({ schedule: weekly })) =>
  publishModel({ runMutation: t.mutation as never }, model, false);

beforeEach(() => {
  vi.useFakeTimers();
  setSystemTime(new Date("2026-01-20T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("model", () => {
  test("every Division I game is modeled, with per-game box lines", () => {
    const model = season();
    // The duplicate listing of 1001 is merged; the Division II-only game is kept
    // because Echo (FCS) plays in it.
    expect(model.games.map((g) => g.gameId).sort()).toEqual(
      ["1001", "1002", "1003", "1004", "1005", "1006", "1007", "1008", "1009", "1010"].sort(),
    );
    const opener = model.games.find((g) => g.gameId === "1001")!;
    expect(opener).toMatchObject({
      seasonType: "regular",
      completed: true,
      neutral: false,
      conferenceGame: true,
      boxScore: true,
      home: {
        teamId: "1",
        name: "Alpha",
        abbreviation: "ALP",
        points: 30,
        rank: 5,
        linked: true,
      },
      away: { teamId: "2", name: "Beta", points: 10, subdivision: "fbs" },
    });
    const lower = model.games.find((g) => g.gameId === "1006")!;
    expect(lower.away).toMatchObject({
      teamId: "900",
      linked: false,
      subdivision: null,
    });
    expect(model.games.find((g) => g.gameId === "1009")!.home.points).toBeNull();
    // Box lines are that game's line, not the season total.
    const box = model.boxes.find((b) => b.gameId === "1001")!;
    const ann = box.home.players.find((p) => p.playerId === "101")!;
    expect(ann).toMatchObject({
      name: "Ann Passer",
      position: "QB",
      linked: true,
    });
    expect(ann.stats.passing).toEqual({
      cmp: 20,
      att: 30,
      yds: 250,
      td: 3,
      int: 1,
    });
    expect(ann.stats.rushing).toMatchObject({ att: 5, yds: 20 });
    expect(model.boxes.every((b) => model.games.find((g) => g.gameId === b.gameId)!.boxScore)).toBe(
      true,
    );
  });

  test("a team box score without player lines still makes a box score, from either side", () => {
    const noLines = aggregatePlayerBox(
      toColumns(playerBoxRows.filter((row) => row.game_id !== "1001")),
    );
    for (const sides of [teamBox, teamBox.filter((row) => row.team_id === "2")]) {
      const model = season({ playerBox: noLines, teamBox: sides });
      expect(model.games.find((g) => g.gameId === "1001")!.boxScore).toBe(true);
      const box = model.boxes.find((b) => b.gameId === "1001")!;
      expect([...box.home.players, ...box.away.players]).toEqual([]);
      expect(box.away.totals).not.toBeNull();
    }
    const none = season({ playerBox: noLines, teamBox: [] });
    expect(none.games.find((g) => g.gameId === "1001")!.boxScore).toBe(false);
    expect(none.boxes.find((b) => b.gameId === "1001")).toBeUndefined();
  });

  test("players carry a production score for browse ordering", () => {
    const model = season();
    const ann = model.players.find((p) => p.playerId === "101")!;
    expect(ann.production).toBe(cfbProduction(ann.stats));
    expect(ann.production).toBeGreaterThan(0);
    expect(model.players.find((p) => p.playerId === "106")!.production).toBe(0);
  });
});

describe("public queries", () => {
  test("the playoff field is served in seed order, drawn as the standings draw each team", async () => {
    const t = makeTest();
    const poll = modelPoll(rankingsPage)!;
    await publish(
      t,
      season({
        schedule: weekly,
        poll: {
          ...poll,
          seeds: [
            { seed: 1, teamId: "2", name: "Beta as published" },
            { seed: 2, teamId: "1", name: "Alpha as published" },
            { seed: 3, teamId: null, name: "Nobody the page links" },
            { seed: 4, teamId: "987654", name: "A team outside Division I" },
          ],
        },
      }),
    );
    const { seeds } = (await t.query(api.cfb.weeks, {}))!;
    expect(seeds.map(({ seed, teamId, name }) => [seed, teamId, name])).toEqual([
      [1, "2", "Beta"],
      [2, "1", "Alpha"],
      [4, "987654", "A team outside Division I"],
    ]);
    expect(seeds[1].abbreviation).toBe("ALP");
    expect(seeds[2]).toMatchObject({ abbreviation: null, logo: null });
  });

  test("weeks and the scoreboard default to the latest week with a result", async () => {
    const t = makeTest();
    await publish(t);
    const weeks = (await t.query(api.cfb.weeks, {}))!;
    expect(weeks.weeks.at(-1)).toMatchObject({
      seasonType: "postseason",
      week: 1,
      games: 1,
    });
    expect(weeks.current).toEqual({ seasonType: "postseason", week: 1 });
    // No playoff field is published with this poll.
    expect(weeks.seeds).toEqual([]);
    const board = (await t.query(api.cfb.scoreboard, {}))!;
    expect(board).toMatchObject({
      season: 2025,
      seasonType: "postseason",
      week: 1,
    });
    expect(board.games.map((g) => g.gameId)).toEqual(["1008"]);
    const regular = (await t.query(api.cfb.scoreboard, {
      seasonType: "regular",
    }))!;
    expect(regular.games.every((g) => g.seasonType === "regular")).toBe(true);
    const week = weekly.findIndex((r) => r.game_id === "1002");
    const one = (await t.query(api.cfb.scoreboard, {
      seasonType: "regular",
      week,
    }))!;
    expect(one.games.map((g) => g.gameId)).toEqual(["1002"]);
    const fcs = (await t.query(api.cfb.scoreboard, {
      seasonType: "regular",
      week: weekly.findIndex((r) => r.game_id === "1006"),
      subdivision: "fcs",
    }))!;
    expect(fcs.games.map((g) => g.gameId)).toEqual(["1006"]);
    expect(await t.query(api.cfb.scoreboard, { season: 1999 })).toBeNull();
  });

  test("a game profile returns the active generation's game and box score", async () => {
    const t = makeTest();
    await publish(t);
    const profile = (await t.query(api.cfb.game, { id: "1001" }))!;
    expect(profile.game.home.points).toBe(30);
    expect(profile.box!.home.players.some((p) => p.playerId === "101")).toBe(true);
    expect((await t.query(api.cfb.game, { id: "1010" }))!.box).toBeNull();
    expect(await t.query(api.cfb.game, { id: "424242" })).toBeNull();
    expect(await t.query(api.cfb.game, { id: "not-an-id" })).toBeNull();
    // A republished season is visible at once, even before cleanup.
    await publish(
      t,
      season({
        schedule: weekly.map((row) =>
          row.game_id === "1009"
            ? { ...row, completed: true, home_points: 31, away_points: 3 }
            : row,
        ),
      }),
    );
    expect((await t.query(api.cfb.game, { id: "1009" }))!.game.home.points).toBe(31);
  });

  test("a player's game log is one read and matches the game box scores", async () => {
    const t = makeTest();
    await publish(t);
    const log = (await t.query(api.cfb.playerGames, { id: "101", season: 2025 }))!;
    expect(log).toMatchObject({ season: 2025, teamId: "1" });
    const team = (await t.query(api.cfb.team, { id: "1", season: 2025 }))!;
    const completed = team.team.schedule.filter((game) => game.completed);
    expect(log.entries.map((entry) => entry.game)).toEqual(completed);
    expect(log.entries.length).toBeGreaterThan(1);
    // Every entry equals what the game's own box score says of the player.
    for (const entry of log.entries) {
      const box = (await t.query(api.cfb.game, { id: entry.game.gameId }))?.box;
      const side = box?.home.teamId === "1" ? box.home : box?.away.teamId === "1" ? box.away : null;
      expect(entry.boxScore).toBe(side !== null);
      expect(entry.stats).toEqual(side?.players.find((p) => p.playerId === "101")?.stats ?? null);
    }
    const opener = log.entries.find((entry) => entry.game.gameId === "1001")!;
    expect(opener.stats!.passing).toMatchObject({ cmp: 20, att: 30, yds: 250 });
    // A game without a published box score is unknown, not "did not play".
    expect(log.entries.some((entry) => !entry.boxScore && entry.stats === null)).toBe(true);
    expect(await t.query(api.cfb.playerGames, { id: "101", season: 1999 })).toBeNull();
    expect(await t.query(api.cfb.playerGames, { id: "424242", season: 2025 })).toBeNull();
    expect(await t.query(api.cfb.playerGames, { id: "nope", season: 2025 })).toBeNull();
  });

  test("the teams directory groups Division I by subdivision and conference", async () => {
    const t = makeTest();
    await publish(t);
    const directory = (await t.query(api.cfb.teams, {}))!;
    expect(directory.fbs.map((c) => c.name)).toEqual(["Big Test", "Other Conf"]);
    expect(directory.fbs[0].teams.map((team) => team.name)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(directory.fcs.flatMap((c) => c.teams.map((team) => team.teamId)).sort()).toEqual([
      "5",
      "6",
    ]);
  });

  test("players browse by production, filter by group and team, and page", async () => {
    const t = makeTest();
    const model = season({ schedule: weekly });
    await publish(t, model);
    const all = (await t.query(api.cfb.players, { limit: 50 }))!;
    const values = all.players.map((p) => p.production);
    expect(values).toEqual([...values].sort((a, b) => b - a));
    expect(all.players).toHaveLength(model.players.length);
    const qbs = (await t.query(api.cfb.players, { group: "QB", limit: 5 }))!;
    expect(qbs.players.every((p) => p.group === "QB")).toBe(true);
    expect(qbs.cursor).not.toBeNull();
    const next = (await t.query(api.cfb.players, {
      group: "QB",
      limit: 5,
      cursor: qbs.cursor,
    }))!;
    expect(next.players[0].production).toBeLessThanOrEqual(qbs.players.at(-1)!.production);
    expect(next.players.some((p) => qbs.players.some((q) => q.playerId === p.playerId))).toBe(
      false,
    );
    const alpha = (await t.query(api.cfb.players, { teamId: "1", limit: 2 }))!;
    expect(alpha.players.every((p) => p.teamId === "1")).toBe(true);
    expect(alpha.cursor).toBe("2");
    const rest = (await t.query(api.cfb.players, {
      teamId: "1",
      limit: 50,
      cursor: "2",
    }))!;
    expect(rest.cursor).toBeNull();
    expect(await t.query(api.cfb.players, { group: "NOPE" })).toBeNull();
    await expect(t.query(api.cfb.players, { limit: 51 })).rejects.toThrow();
  });
});

describe("snapshot", () => {
  test("shows the latest week with results, the AP top five and top three leaders", async () => {
    const t = makeTest();
    await publish(t);
    const snapshot = (await t.query(api.cfb.snapshot, {}))!;
    expect(snapshot).toMatchObject({
      season: 2025,
      seasonType: "postseason",
      week: 1,
    });
    expect(snapshot.games.map((g) => g.gameId)).toEqual(["1008"]);
    expect(snapshot.games[0].home).toMatchObject({ name: "Alpha", points: 31 });
    expect(snapshot.poll!.ranks.length).toBeLessThanOrEqual(5);
    expect(snapshot.leaders.map((l) => l.key)).toContain("passYds");
    expect(snapshot.leaders.every((l) => l.rows.length <= 3)).toBe(true);
    expect(await makeTest().query(api.cfb.snapshot, {})).toBeNull();
  });
});
