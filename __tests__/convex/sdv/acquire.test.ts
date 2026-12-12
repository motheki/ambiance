import { expect, test, vi } from "vite-plus/test";
import { fetchMock } from "../fetch-mock";
import { parquetWriteBuffer } from "hyparquet-writer";
import { fetchSeason, probeSources, seasonAssets } from "../../../convex/nflverse/source";
import { buildSeason, type SeasonInput, type SourceRow } from "../../../convex/nflverse/model";
import { franchisesIn } from "../../../src/lib/football/franchises";
import { ESPN_HISTORY_VERSION, overlayCurrentSeason } from "../../../convex/sdv/espn";

const base = "https://github.com/nflverse/nflverse-data/releases/download/";
function parquet(rows: Record<string, string | number | null>[]): ArrayBuffer {
  return parquetWriteBuffer({
    columnData: Object.keys(rows[0]).map((name) => ({
      name,
      data: rows.map((r) => r[name]),
      type: rows.some((r) => typeof r[name] === "number") ? "DOUBLE" : "STRING",
    })),
  });
}
const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "content-type": "application/json" },
  });
const side = (homeAway: string, id: string, score: string) => ({
  homeAway,
  score,
  team: { id },
});
const final = (id: string, date: string, home: [string, string], away: [string, string]) => ({
  id,
  date,
  season: { year: 1994, type: 2 },
  status: { type: { name: "STATUS_FINAL", completed: true } },
  competitions: [{ competitors: [side("home", ...home), side("away", ...away)] }],
});

/** Offline double for every upstream: release assets and ESPN, by URL. */
function upstream(season: number, extra: (url: URL) => Response | undefined = () => undefined) {
  const assets = seasonAssets(season, false);
  const files: Record<string, Record<string, string | number | null>[]> = {
    teams: [{ team_abbr: "BUF", team_name: "Buffalo Bills" }],
    players: [
      {
        gsis_id: "00-0000001",
        display_name: "Jim Kelly",
        espn_id: "101",
        position: "QB",
      },
    ],
    rosters: [
      {
        season,
        team: "BUF",
        full_name: "Jim Kelly",
        gsis_id: "00-0000001",
        position: "QB",
      },
      {
        season,
        team: "NYJ",
        full_name: "Boomer Esiason",
        gsis_id: "00-0000002",
        position: "QB",
      },
    ],
    schedules: [
      {
        season: 2024,
        game_id: "2024_01_KC_BUF",
        game_type: "REG",
        week: 1,
        home_team: "BUF",
        away_team: "KC",
        gameday: "2024-09-08",
      },
    ],
  };
  return fetchMock().mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    expect(init?.credentials).toBe("omit");
    expect(new Headers(init?.headers).get("authorization")).toBeNull();
    if (init?.method === "HEAD" && url.href.startsWith(base))
      return new Response(null, {
        headers: { etag: '"v1"', "content-length": "100" },
      });
    const asset = assets.find((a) => url.href === `${base}${a.path}.parquet`);
    if (asset) return new Response(parquet(files[asset.dataset]));
    const special = extra(url);
    if (special) return special;
    if (url.hostname === "sports.core.api.espn.com") {
      const id = /\/seasons\/1994\/teams\/(\d+)$/.exec(url.pathname)?.[1];
      return json({
        id,
        displayName: `Club ${id}`,
        abbreviation: "buf",
        color: "00338D",
      });
    }
    if (url.pathname.endsWith("/scoreboard"))
      return json({
        events:
          url.searchParams.get("dates") === "1994"
            ? [
                final("140904002", "1994-09-04T04:00Z", ["2", "3"], ["20", "23"]),
                final("140911020", "1994-09-11T04:00Z", ["20", "0"], ["2", "0"]),
              ]
            : [],
      });
    if (url.pathname.endsWith("/summary")) {
      if (url.searchParams.get("event") !== "140904002")
        return new Response(JSON.stringify({ code: 404 }), { status: 404 });
      return json({
        boxscore: {
          players: [
            {
              team: { id: "2" },
              statistics: [
                {
                  name: "passing",
                  keys: ["completions/passingAttempts", "passingYards"],
                  athletes: [
                    {
                      athlete: {
                        id: "101",
                        firstName: "Jim",
                        lastName: "Kelly",
                      },
                      stats: ["20/35", "211"],
                    },
                  ],
                },
              ],
            },
            {
              team: { id: "20" },
              statistics: [
                {
                  name: "passing",
                  keys: ["completions/passingAttempts", "passingYards"],
                  athletes: [
                    {
                      athlete: {
                        id: "202",
                        firstName: "Boomer",
                        lastName: "Esiason",
                      },
                      stats: ["18/26", "241"],
                    },
                  ],
                },
              ],
            },
          ],
        },
      });
    }
    throw new Error(`Unexpected URL ${url.href}`);
  });
}

test("a 1994 season is assembled offline: NFLverse rosters, ESPN teams, results and box scores", async () => {
  const fetcher = upstream(1994);
  const input = await fetchSeason(1994, fetcher, false);
  expect(input.sources.map((source) => [source.name, source.rows])).toEqual([
    ["NFLverse · players", 1],
    ["NFLverse · rosters", 2],
    ["NFLverse · schedules", 0],
    ["ESPN · season teams", 28],
    ["ESPN · schedule and results", 2],
    ["ESPN · box scores", 2],
  ]);
  expect(input.teams).toHaveLength(franchisesIn(1994).length);
  // Boomer Esiason has no NFLverse ESPN id; one season's evidence supplies it.
  expect(input.rosters.map((row) => row.espn_id ?? "")).toEqual(["", "202"]);
  const projection = buildSeason(input);
  expect(projection.games.map(({ game }) => [game.id, game.completed, game.status])).toEqual([
    ["1994_01_NYJ_BUF", true, "Final"],
    ["1994_02_BUF_NYJ", false, "Result not recorded by ESPN"],
  ]);
  expect(
    projection.players.map((player) => [player.id, player.team, player.passingYards, player.games]),
  ).toEqual([
    ["00-0000002", "20", 241, 1],
    ["00-0000001", "2", 211, 1],
  ]);
  const bills = projection.teams.find((team) => team.team.id === "2")!;
  expect(bills.team.name).toBe("Club 2");
  expect(Object.fromEntries(bills.metrics.map((m) => [m.key, m.value]))).toMatchObject({
    games: 1,
    wins: 0,
    losses: 1,
    points_for: 3,
    points_against: 23,
  });
  // One summary per recorded game; a 404 summary is a game without a box score.
  const summaries = fetcher.mock.calls.filter(([url]) => String(url).includes("/summary"));
  expect(summaries).toHaveLength(2);
});

test("an ESPN outage fails the season instead of publishing it without games", async () => {
  const fetcher = upstream(1994, (url) =>
    url.pathname.endsWith("/scoreboard") ? new Response("nope", { status: 400 }) : undefined,
  );
  await expect(fetchSeason(1994, fetcher, false)).rejects.toThrow();
});

test("source revisions carry the ESPN facts a projection depends on", async () => {
  const history = await probeSources(
    1994,
    { currentSeason: 2026, completedSeasons: 106 },
    null,
    upstream(1994),
  );
  expect(history.revision.espn).toBe(ESPN_HISTORY_VERSION);
  expect(history.unchanged).toBe(false);
  const again = await probeSources(
    1994,
    { currentSeason: 2026, completedSeasons: 106 },
    history.revision,
    upstream(1994),
  );
  expect(again.unchanged).toBe(true);
  // A release-only season has no ESPN component at all.
  const modern = await probeSources(
    2010,
    { currentSeason: 2026, completedSeasons: 106 },
    null,
    upstream(2010),
  );
  expect(modern.revision.espn).toBeUndefined();
});

test("a new final score changes the current season's revision; a kickoff does not", async () => {
  const retention = { currentSeason: 2026, completedSeasons: 0 };
  const board = (status: string, score: string) => (url: URL) =>
    url.pathname.endsWith("/scoreboard")
      ? json({
          events:
            url.searchParams.get("dates") === "2026"
              ? [
                  {
                    id: "401",
                    date: "2026-11-22T18:00Z",
                    season: { year: 2026, type: 2 },
                    week: { number: 11 },
                    status: {
                      type: {
                        name: status,
                        completed: status === "STATUS_FINAL",
                      },
                    },
                    competitions: [
                      {
                        competitors: [side("home", "2", score), side("away", "12", score)],
                      },
                    ],
                  },
                ]
              : [],
        })
      : undefined;
  const probe = (
    status: string,
    score: string,
    previous = null as Parameters<typeof probeSources>[2],
  ) => probeSources(2026, retention, previous, upstream2026(board(status, score)));
  const scheduled = await probe("STATUS_SCHEDULED", "0");
  expect(scheduled.revision.espn).toMatch(/^espn-current-[a-f0-9]{32}$/);
  expect((await probe("STATUS_IN_PROGRESS", "7", scheduled.revision)).unchanged).toBe(true);
  expect((await probe("STATUS_FINAL", "24", scheduled.revision)).unchanged).toBe(false);
});
function upstream2026(extra: (url: URL) => Response | undefined) {
  const assets = seasonAssets(2026, true);
  return fetchMock().mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (assets.some((a) => url.href === `${base}${a.path}.parquet`) && init?.method === "HEAD")
      return new Response(null, {
        headers: { etag: '"v1"', "content-length": "100" },
      });
    const special = extra(url);
    if (special) return special;
    throw new Error(`Unexpected URL ${url.href}`);
  });
}

/** The season in progress as the releases hold it mid-week: Thursday's game is
 * in the weekly statistics, Sunday's two games have only just ended. */
function inProgress(): SeasonInput {
  const game = (
    id: string,
    espn: string,
    home: string,
    away: string,
    scores?: [string, string],
  ) => ({
    season: "2026",
    game_id: id,
    game_type: "REG",
    week: "11",
    home_team: home,
    away_team: away,
    gameday: "2026-11-22",
    gametime: "13:00",
    home_score: scores?.[0] ?? "",
    away_score: scores?.[1] ?? "",
    espn,
  });
  const weekly = (gameId: string, team: string, opponent: string, extra: SourceRow) => ({
    season: "2026",
    season_type: "REG",
    week: "11",
    game_id: gameId,
    team,
    opponent_team: opponent,
    ...extra,
  });
  return {
    season: 2026,
    retrievedAt: "2026-11-23T00:00:00.000Z",
    teams: ["BUF", "KC", "PHI", "DAL", "SEA", "SF"].map((abbr) => ({
      team_abbr: abbr,
      team_name: `${abbr} club`,
    })),
    players: [
      { gsis_id: "00-0000031", espn_id: "31", display_name: "James Cook", position: "RB" },
      { gsis_id: "00-0000032", espn_id: "32", display_name: "Isiah Pacheco", position: "RB" },
      { gsis_id: "00-0000041", display_name: "Saquon Barkley", position: "RB" },
    ],
    rosters: [
      { season: "2026", team: "BUF", full_name: "James Cook", gsis_id: "00-0000031" },
      { season: "2026", team: "KC", full_name: "Isiah Pacheco", gsis_id: "00-0000032" },
      { season: "2026", team: "PHI", full_name: "Saquon Barkley", gsis_id: "00-0000041" },
    ],
    schedules: [
      game("2026_11_KC_BUF", "401", "BUF", "KC"),
      game("2026_11_DAL_PHI", "402", "PHI", "DAL", ["31", "17"]),
      game("2026_11_SF_SEA", "403", "SEA", "SF"),
    ],
    playerStats: [
      weekly("2026_11_DAL_PHI", "PHI", "DAL", { player_id: "00-0000041", rushing_yards: "120" }),
    ],
    teamStats: [
      weekly("2026_11_DAL_PHI", "PHI", "DAL", { rushing_yards: "150" }),
      weekly("2026_11_DAL_PHI", "DAL", "PHI", { rushing_yards: "90" }),
    ],
    plays: [],
    sources: [],
  };
}
const rusher = (
  teamId: string,
  athletes: [id: string, first: string, last: string, yards: string][],
) => ({
  team: { id: teamId },
  statistics: [
    {
      name: "rushing",
      keys: ["rushingAttempts", "rushingYards"],
      athletes: athletes.map(([id, firstName, lastName, yards]) => ({
        athlete: { id, firstName, lastName },
        stats: ["20", yards],
      })),
    },
  ],
});
function liveEspn(summaries: Record<string, () => Response>) {
  const event = (id: string, home: [string, string], away: [string, string]) => ({
    ...final(id, "2026-11-22T18:00Z", home, away),
    season: { year: 2026, type: 2 },
    week: { number: 11 },
  });
  return fetchMock().mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    expect(init?.credentials).toBe("omit");
    if (url.pathname.endsWith("/scoreboard"))
      return json({
        events:
          url.searchParams.get("dates") === "2026"
            ? [
                event("401", ["2", "27"], ["12", "20"]),
                event("402", ["21", "31"], ["6", "17"]),
                event("403", ["26", "24"], ["25", "21"]),
              ]
            : [],
      });
    if (url.pathname.endsWith("/summary")) {
      const answer = summaries[url.searchParams.get("event") ?? ""];
      if (answer) return answer();
    }
    throw new Error(`Unexpected URL ${url.href}`);
  });
}

test("a game that has just ended gets its box score from ESPN until the release holds it", async () => {
  const fetcher = liveEspn({
    "401": () =>
      json({
        boxscore: {
          players: [
            rusher("2", [["31", "James", "Cook", "88"]]),
            // An athlete the crosswalk does not know yet keeps an ESPN identity.
            rusher("12", [
              ["32", "Isiah", "Pacheco", "61"],
              ["999", "New", "Signing", "4"],
            ]),
          ],
        },
      }),
    // ESPN has no summary for this one yet: a result without a box score.
    "403": () => new Response(JSON.stringify({ code: 404 }), { status: 404 }),
  });
  const input = inProgress();
  await overlayCurrentSeason(input, fetcher);
  // The game the release already covers is never asked for.
  const asked = fetcher.mock.calls
    .map(([url]) => new URL(String(url)))
    .filter((url) => url.pathname.endsWith("/summary"))
    .map((url) => url.searchParams.get("event"));
  expect(asked.sort()).toEqual(["401", "403"]);
  expect(input.sources.map((source) => [source.name, source.rows])).toEqual([
    ["ESPN · scoreboard", 2],
    ["ESPN · box scores", 3],
  ]);
  expect(input.playerStats.map((row) => [row.game_id, row.player_id, row.rushing_yards])).toEqual([
    ["2026_11_DAL_PHI", "00-0000041", "120"],
    ["2026_11_KC_BUF", "espn-31", "88"],
    ["2026_11_KC_BUF", "espn-32", "61"],
    ["2026_11_KC_BUF", "espn-999", "4"],
  ]);
  expect(input.teamStats.map((row) => [row.game_id, row.team, row.rushing_yards])).toEqual([
    ["2026_11_DAL_PHI", "PHI", "150"],
    ["2026_11_DAL_PHI", "DAL", "90"],
    ["2026_11_KC_BUF", "BUF", "88"],
    ["2026_11_KC_BUF", "KC", "65"],
  ]);
  const projection = buildSeason(input);
  // ESPN ids resolve to the same players the release statistics name; the one
  // nobody has crosswalked is ESPN's own until the release names him.
  expect(
    projection.players
      .filter((player) => player.rushingYards !== null)
      .map((player) => [player.id, player.rushingYards])
      .sort(),
  ).toEqual([
    ["00-0000031", 88],
    ["00-0000032", 61],
    ["00-0000041", 120],
    ["espn-999", 4],
  ]);
  const bills = projection.games.find(({ game }) => game.id === "2026_11_KC_BUF")!;
  expect(bills.game).toMatchObject({ completed: true, homeScore: 27, awayScore: 20 });
  expect(bills.playerStats.map((line) => line.player.id).sort()).toEqual([
    "00-0000031",
    "00-0000032",
    "espn-999",
  ]);
  expect(bills.teamStats).toHaveLength(2);
  const seahawks = projection.games.find(({ game }) => game.id === "2026_11_SF_SEA")!;
  expect(seahawks.game.completed).toBe(true);
  expect(seahawks.playerStats).toEqual([]);
});

test("a summary that fails, covers one side or names other teams never fails the scores", async () => {
  const fetcher = liveEspn({
    // Only the home side's lines have arrived.
    "401": () => json({ boxscore: { players: [rusher("2", [["31", "James", "Cook", "88"]])] } }),
    // Another game's teams under this game's id.
    "403": () =>
      json({
        boxscore: {
          players: [
            rusher("2", [["31", "James", "Cook", "88"]]),
            rusher("12", [["32", "Isiah", "Pacheco", "61"]]),
          ],
        },
      }),
  });
  const input = inProgress();
  const before = input.playerStats.length;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await overlayCurrentSeason(input, fetcher);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
  expect(input.playerStats).toHaveLength(before);
  expect(input.teamStats).toHaveLength(2);
  expect(input.sources.map((source) => source.name)).toEqual(["ESPN · scoreboard"]);
  expect(input.schedules.map((row) => [row.home_score, row.away_score])).toEqual([
    ["27", "20"],
    ["31", "17"],
    ["24", "21"],
  ]);
  expect(() => buildSeason(input)).not.toThrow();
});
