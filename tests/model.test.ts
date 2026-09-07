import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  League,
  assemblePlayers,
  historicalStats,
  historySignal,
  injuryHistory,
  nameKey,
  opportunityStats,
  rankPlayers,
  rounded,
  teamKey,
} from "../src/lib/model";
import type {
  AssemblyData,
  HistorySeason,
  RankablePlayer,
  Row,
} from "../src/lib/model";
import {
  fetchNews,
  fetchSources,
  readAdp,
  readFrame,
  readRankings,
  scriptJson,
  sourceJobs,
} from "../src/lib/sources";
import { boardJson, buildBoard, writeBoard } from "../scripts/build-board";
const temporary: string[] = [];
async function temp(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "ambiance-model-test-"));
  temporary.push(path);
  return path;
}
afterEach(async () => {
  await Promise.all(
    temporary
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});
function pool(): RankablePlayer[] {
  const players: RankablePlayer[] = [];
  for (const [pos, base] of [
    ["QB", 400],
    ["RB", 350],
    ["WR", 300],
    ["TE", 200],
  ] as const)
    for (let index = 0; index < 80; index++)
      players.push({
        id: `${pos}${index}`,
        name: `${pos}${index}`,
        pos,
        plan_points: base - index * 3,
        ecr: players.length + 1,
        history_signal: 0,
        market_rank: null,
        context: {},
      });
  return players;
}
const seasonStats = (
  ppg: number,
  extra: Partial<HistorySeason> = {},
): HistorySeason => ({
  games: 17,
  points: ppg * 17,
  ppg,
  targets: 10,
  receptions: 5,
  carries: 0,
  rec_yards: 60,
  rush_yards: 0,
  target_share: 0.2,
  late_ppg_change: null,
  team: "CIN",
  ...extra,
});
describe("draft model parity", () => {
  it("normalizes identity aliases without joining different players", () => {
    expect(nameKey("Ken Walker III")).toBe(nameKey("Kenneth Walker III"));
    expect(nameKey("James Cook III")).toBe(nameKey("James Cook"));
    expect(nameKey("Kenny Gainwell")).toBe(nameKey("Kenneth Gainwell"));
    expect(nameKey("Brian Robinson Jr.")).not.toBe(nameKey("Bijan Robinson"));
    expect(teamKey("HST")).toBe("HOU");
    expect(teamKey(null)).toBe("FA");
  });
  it("rejects unsupported scoring and invalid roster counts", () => {
    for (const settings of [
      { qb: 2 },
      { pass_td: 6 },
      { teams: 0 },
      { bench: -1 },
      { wr: 0 },
      { flex: 1.5 },
    ])
      expect(() => new League(settings).validate()).toThrow();
    expect(new League().toDict().rounds).toBe(15);
  });
  it("excludes playoffs and preserves final team and minimum trend sample", () => {
    const rows: Row[] = [
      [1, 10, "REG"],
      [10, 20, "REG"],
      [19, 100, "POST"],
    ].map(([week, points, kind]) => ({
      player_id: "test",
      season: 2025,
      week,
      season_type: kind,
      position: "WR",
      game_id: String(week),
      fantasy_points_ppr: points,
      targets: 5,
      receptions: 3,
      carries: 0,
      receiving_yards: 70,
      rushing_yards: 0,
      target_share: 0.25,
      team: "CIN",
    }));
    const stats = historicalStats([rows]).test["2025"];
    expect(stats).toMatchObject({
      games: 2,
      ppg: 15,
      targets: 10,
      late_ppg_change: null,
      team: "CIN",
    });
    expect(historicalStats([[]])).toEqual({});
  });
  it("deduplicates injury weeks and excludes rest and personal absences", () => {
    const row = {
      gsis_id: "test",
      game_type: "REG",
      season: 2024,
      week: 2,
      report_primary_injury: "Ankle",
      practice_primary_injury: null,
      report_status: "Out",
    };
    expect(injuryHistory([[row, row, row]]).test[0]).toEqual({
      season: 2024,
      injuries: ["Ankle"],
      out_weeks: 1,
      report_weeks: 1,
    });
    for (const injury of [
      "Not injury related - resting player",
      "rest",
      "personal",
    ])
      expect(
        injuryHistory([[{ ...row, report_primary_injury: injury }]]),
      ).toEqual({});
    expect(injuryHistory([[{ ...row, game_type: "POST" }]])).toEqual({});
  });
  it("fills flex demand before selecting replacement players", () => {
    const [, baseline] = rankPlayers(pool(), new League({ teams: 6 }));
    expect(baseline.QB.position_rank).toBe(7);
    expect(baseline.RB.position_rank).toBeGreaterThan(13);
    expect(baseline.WR.position_rank).toBe(13);
    expect(() => rankPlayers([], new League())).toThrow(
      "Insufficient QB projections",
    );
  });
  it("recomputes expected PPR and excludes postseason weeks", () => {
    const row = {
      player_id: "test",
      week: 1,
      game_id: "one",
      pass_yards_gained_exp: 250,
      pass_touchdown_exp: 2,
      pass_interception_exp: 1,
      rec_yards_gained_exp: 50,
      rush_yards_gained_exp: 20,
      rec_touchdown_exp: 1,
      rush_touchdown_exp: 1,
      receptions_exp: 5,
      rec_fumble_lost: 1,
      rush_fumble_lost: 0,
      pass_two_point_conv_exp: 1,
      rec_two_point_conv_exp: 0,
      rush_two_point_conv_exp: 0,
    };
    expect(opportunityStats([row, { ...row, week: 19 }]).test).toEqual({
      games: 1,
      expected_ppg: 40,
    });
  });
  it("caps and discounts history signals after coaching/team changes", () => {
    const history = {
      "2025": seasonStats(30, { late_ppg_change: 10 }),
      "2024": seasonStats(5),
    };
    expect(
      historySignal(history, 2026, { games: 17, expected_ppg: 40 }, false)[1],
    ).toBe(3);
    expect(
      historySignal(history, 2026, { games: 17, expected_ppg: 40 }, true)[1],
    ).toBe(1.5);
    expect(historySignal({}, 2026, null, false)).toEqual([null, 0]);
    expect(
      historySignal(
        { "2025": seasonStats(10, { games: 3 }) },
        2026,
        null,
        false,
      ),
    ).toEqual([10, 0]);
  });
  it("keeps specialists late, applies editorial round floors and distinguishes market order", () => {
    const players = pool();
    players[0].context = { min_round: 12 };
    players[0].market_rank = 1;
    players.push({
      id: "K",
      name: "K",
      pos: "K",
      plan_points: null,
      ecr: 2,
      history_signal: 0,
      market_rank: 20,
      context: {},
    });
    const [ranked] = rankPlayers(players, new League());
    expect(ranked.find((p) => p.id === "QB0")!.score).toBeGreaterThanOrEqual(
      133,
    );
    expect(ranked.at(-1)!.id).toBe("K");
    expect(ranked.at(-1)!.market_edge).toBe(20 - ranked.length);
  });
  it("matches Python ties-to-even rounding and refuses non-finite output", () => {
    expect(rounded(2.675)).toBe(2.67);
    expect(rounded(1.125)).toBe(1.12);
    expect(rounded(-1.125)).toBe(-1.12);
    expect(rounded(null)).toBeNull();
    expect(() => boardJson({ points: NaN })).toThrow("non-finite");
  });
  it("reconciles unique Sleeper names, team changes, and editorial projection exclusions", () => {
    const data: AssemblyData = {
      season: 2026,
      ids: [],
      sleepers: {
        test: {
          full_name: "Ken Walker III",
          position: "RB",
          gsis_id: "test",
          team: "HST",
          years_exp: 0,
        },
      },
      rankings: {
        year: 2026,
        scoring: "PPR",
        week: 0,
        last_updated: "09/01",
        players: [
          {
            player_id: 1,
            player_name: "Kenneth Walker III",
            player_position_id: "RB",
            player_team_id: "SEA",
            rank_ecr: 10,
          },
        ],
      },
      market: { "1": 20 },
      adp: { "1": 23.5 },
      history: {},
      injuries: {},
      opportunity: {},
      projections: {
        kennethwalker: {
          name: "Kenneth Walker III",
          team: "SEA",
          pos: "RB",
          points: 200,
          games: 17,
          targets: 0,
          receptions: 0,
          rec_yards: 0,
          rec_td: 0,
          carries: 0,
          rush_yards: 0,
          rush_td: 0,
          pass_yards: 0,
          pass_td: 0,
          interceptions: 0,
        },
      },
      coaches: {},
      prior_coaches: {},
      context: { season: 2026, reviewed_at: null, players: {}, teams: {} },
      fp_points: {},
    };
    const player = assemblePlayers(data)[0];
    expect(player).toMatchObject({
      gsis_id: "test",
      team: "HOU",
      rookie: true,
      projection: null,
      plan_points: null,
      market_rank: 20,
      adp: 23.5,
    });
    expect(player.warnings).toHaveLength(2);
    data.projections.kennethwalker.team = "HOU";
    expect(assemblePlayers(data)[0].plan_points).toBe(164.71);
    data.context.players.kennethwalker = {
      projection_invalid: true,
      status: "Out",
    };
    expect(assemblePlayers(data)[0]).toMatchObject({
      projection: null,
      status: "Out",
    });
  });
});
describe("source refresh semantics", () => {
  it("extracts nested JSON assignments without executing scripts", () => {
    expect(
      scriptJson(
        '<script>window.FP.reportConfig = {"table":{"rows":[{"name":"a}b"}]}}; throw Error("do not execute")</script>',
        "window.FP.reportConfig",
      ),
    ).toEqual({ table: { rows: [{ name: "a}b" }] } });
    expect(() =>
      scriptJson("<script>ecrData = broken</script>", "ecrData"),
    ).toThrow("Invalid JSON");
  });
  it("records failed refreshes without promoting cached bytes or changing offline dates", async () => {
    const root = await temp(),
      path = join(root, "ids.csv");
    await writeFile(path, "fantasypros_id,season\n1,2025\n");
    const manifest = await fetchSources(root, 2026, false, {
      jobs: [
        { key: "ids", url: "https://example.test/ids.csv", extension: "csv" },
      ],
      download: async () => {
        throw new Error("network down");
      },
      log: () => {},
    });
    expect(manifest.ids.status).toBe("unavailable");
    expect(manifest.ids.error).toContain("network down");
    expect(await readFile(path, "utf8")).toContain("2025");
    expect(await readFrame(root, manifest, "ids")).toEqual([]);
    expect(
      await fetchSources(root, 2026, true, {
        download: async () => {
          throw new Error("offline must not fetch");
        },
      }),
    ).toEqual(manifest);
  });
  it("refreshes CSV inputs and metadata with bounded concurrency", async () => {
    const root = await temp();
    let active = 0,
      maximum = 0;
    const jobs = Array.from({ length: 9 }, (_, i) => ({
      key: `table${i}`,
      url: `https://example.test/${i}`,
      extension: "csv" as const,
    }));
    const manifest = await fetchSources(root, 2026, false, {
      jobs,
      log: () => {},
      download: async () => {
        active++;
        maximum = Math.max(maximum, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active--;
        return new TextEncoder().encode("fantasypros_id,season\n001,2025\n");
      },
    });
    expect(maximum).toBe(4);
    expect(manifest.table0).toMatchObject({
      status: "ok",
      rows: 1,
      seasons: ["2025"],
    });
    expect(await readFrame(root, manifest, "table0")).toEqual([
      { fantasypros_id: "001", season: "2025" },
    ]);
    expect(sourceJobs(2026)).toHaveLength(19);
  });
  it("requires saved manifests and treats missing offline news as empty", async () => {
    const root = await temp();
    await expect(fetchSources(root, 2026, true)).rejects.toThrow(
      "No saved source manifest",
    );
    expect(await fetchNews(root, [], 180, true)).toEqual({});
  });
  it("does not replace an existing board when required sources fail", async () => {
    const root = await temp();
    const output = join(root, "draft-board.json");
    await writeFile(output, '{"previous":"valid board"}');
    await writeFile(join(root, "manifest.json"), "{}");
    await expect(
      buildBoard(root, 2026, new League(), true, 0, { rawRoot: root }),
    ).rejects.toThrow("Required sources unavailable");
    expect(await readFile(output, "utf8")).toBe('{"previous":"valid board"}');
  });
  it("preserves dated headlines and does not change valuations from news", async () => {
    const root = await temp();
    const players = [
      {
        player_id: 1,
        player_name: "Test",
        player_position_id: "WR",
        rank_ecr: 1,
        player_filename: "test.php",
      },
    ];
    const news = await fetchNews(root, players, 1, false, async () =>
      new TextEncoder().encode(
        '<div class="subsection"><a href="/nfl/news/123/test.php">Test headline</a><span class="timestamp">2 days ago</span></div>',
      ),
    );
    expect(news["1"]).toMatchObject({
      status: "ok",
      headline: "Test headline",
      reported_age: "2 days ago",
    });
    expect(await fetchNews(root, players, 1, true)).toEqual(news);
  });
  it("validates rankings and keeps true ADP separate from market rank", async () => {
    const root = await temp(),
      path = join(root, "rank.txt");
    const data = {
      year: 2026,
      week: 0,
      scoring: "PPR",
      players: Array.from({ length: 200 }, (_, i) => ({
        player_id: i,
        player_name: `Test${i}`,
        player_position_id: "WR",
        rank_ecr: i + 1,
      })),
    };
    await writeFile(
      path,
      `<script>ecrData=${JSON.stringify(data)}; adpData=[{"player_id":1,"rank_ecr":10}]; window.FP.reportConfig={"table":{"rows":[{"id":1,"avg":12.5},{"id":2,"avg":null}]}}</script>`,
    );
    expect((await readRankings(path, 2026))[1]).toEqual({ "1": 10 });
    expect(await readAdp(path)).toEqual({ "1": 12.5 });
    await expect(readRankings(path, 2025)).rejects.toThrow("does not match");
  });
});
const fixtureRoot = resolve(process.env.DRAFT_FIXTURE_ROOT ?? "data/draft");
describe.skipIf(!existsSync(join(fixtureRoot, "raw/manifest.json")))(
  "saved raw data integration",
  () => {
    it("rebuilds the 2026 saved board offline with matching ranks, coverage, and provenance", async () => {
      const root = await temp();
      const reference = JSON.parse(
        await readFile(join(fixtureRoot, "draft-board.json"), "utf8"),
      );
      const board = await buildBoard(root, 2026, new League(), true, 180, {
        rawRoot: join(fixtureRoot, "raw"),
      });
      expect(board.coverage).toEqual(reference.coverage);
      expect(board.baselines).toEqual(reference.baselines);
      expect(board.ranking_date).toBe(reference.ranking_date);
      expect(board.projection_date).toBe(reference.projection_date);
      expect(board.editorial_date).toBe(reference.editorial_date);
      expect(board.teams).toEqual(reference.teams);
      expect(board.prior_teams).toEqual(reference.prior_teams);
      const comparable = (players: typeof board.players) =>
        players.map((p) => ({
          id: p.id,
          rank: p.rank,
          plan_points: p.plan_points,
          vor: p.vor,
          market_rank: p.market_rank,
          adp: p.adp,
          status: p.status,
          injury: p.injury,
          news: p.news,
        }));
      expect(comparable(board.players)).toEqual(comparable(reference.players));
      // Polars SIMD aggregation and JS summation can straddle a half-cent boundary.
      // Require identical draft order and at most one cent of numerical drift.
      for (const [index, player] of board.players.entries()) {
        expect(
          Math.abs(player.score - reference.players[index].score),
        ).toBeLessThanOrEqual(0.010000001);
        expect(
          Math.abs(
            player.history_signal - reference.players[index].history_signal,
          ),
        ).toBeLessThanOrEqual(0.010000001);
        if (!player.gsis_id) expect(player.opportunity).toBeNull();
      }
      for (const [key, source] of Object.entries(board.sources))
        expect(source.retrieved_at).toBe(reference.sources[key].retrieved_at);
      await writeBoard(board, root);
      expect(
        JSON.parse(await readFile(join(root, "draft-board.json"), "utf8")),
      ).toEqual(JSON.parse(boardJson(board)));
    }, 60_000);
  },
);
