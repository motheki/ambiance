import { describe, expect, test, vi } from "vite-plus/test";
import { fetchMock } from "../fetch-mock";
import { cfbFixture, playerBoxRows, schedule, teamBox, toColumns } from "../../fixtures/cfb-season";
import {
  LIVE_BOX_DAYS,
  LIVE_BOX_GAMES,
  pendingBoxes,
  summaryBox,
  toColumns as liveColumns,
} from "../../../convex/cfb/live_box";
import { fillLiveBoxes } from "../../../convex/cfb/acquire";
import { aggregatePlayerBox, modelSeason } from "../../../convex/cfb/model";
import { withSdv } from "../../../convex/sdv/client";

type Row = Record<string, unknown>;
const DAY = 86_400_000;
/** The morning after the season opener (game 1001, Alpha 30, Beta 10). */
const NEXT_MORNING = new Date("2025-09-07T12:00:00Z");
const OPENER = { gameId: "1001", homeId: "1", awayId: "2" };

/** An ESPN game summary holding exactly the lines the files hold for a game. */
function summaryOf(gameId: string, players: Row[] = playerBoxRows, teams: Row[] = teamBox) {
  const sides = new Map<string, Map<string, Row[]>>();
  for (const row of players) {
    if (row.game_id !== gameId) continue;
    const categories = sides.get(String(row.team_id)) ?? new Map<string, Row[]>();
    sides.set(String(row.team_id), categories);
    const lines = categories.get(String(row.category)) ?? [];
    categories.set(String(row.category), lines);
    lines.push(row);
  }
  const identity = new Set(["athlete_id", "athlete_name", "team_id", "game_id", "category"]);
  return {
    boxscore: {
      players: [...sides].map(([teamId, categories]) => ({
        team: { id: teamId },
        statistics: [...categories].map(([name, lines]) => {
          const keys = Object.keys(lines[0]).filter((key) => !identity.has(key));
          return {
            name,
            keys,
            athletes: lines.map((row) => ({
              athlete: { id: row.athlete_id, displayName: row.athlete_name },
              stats: keys.map((key) => row[key]),
            })),
          };
        }),
      })),
      teams: teams
        .filter((row) => row.game_id === gameId)
        .map((row) => ({
          team: { id: row.team_id },
          statistics: Object.entries(row)
            .filter(([name]) => !identity.has(name))
            .map(([name, displayValue]) => ({ name, displayValue })),
        })),
    },
  };
}
const without = (rows: Row[], gameId: string) => rows.filter((row) => row.game_id !== gameId);

describe("games waiting for a box score file", () => {
  const covered = new Set(["1003"]);
  test("a finished Division I game of the last days that no file covers", () => {
    expect(pendingBoxes(schedule, new Set(), NEXT_MORNING)).toEqual([
      // The duplicate listing under a placeholder id is another id to ask about.
      OPENER,
      { gameId: "77", homeId: "1", awayId: "2" },
    ]);
    expect(pendingBoxes(schedule, new Set(["1001", "77"]), NEXT_MORNING)).toEqual([]);
  });
  test("not a game still to be played, without a score, or older than the window", () => {
    const row = schedule.find((game) => game.game_id === "1003")!;
    const now = new Date(Date.parse(String(row.start_date)) + DAY);
    const ids = (rows: Row[], at = now, has = new Set<string>()) =>
      pendingBoxes(rows, has, at).map((game) => game.gameId);
    expect(ids([row])).toEqual(["1003"]);
    expect(ids([row], now, covered)).toEqual([]);
    expect(ids([{ ...row, completed: false }])).toEqual([]);
    expect(ids([{ ...row, home_points: null }])).toEqual([]);
    // Kickoff is still ahead: the row's "completed" cannot be this game's.
    expect(ids([row], new Date(Date.parse(String(row.start_date)) - DAY))).toEqual([]);
    const late = new Date(Date.parse(String(row.start_date)) + (LIVE_BOX_DAYS + 1) * DAY);
    expect(ids([row], late)).toEqual([]);
    // Lower divisions have no pages here; one Division I side is enough.
    expect(ids([{ ...row, home_division: "ii", away_division: "iii" }])).toEqual([]);
    expect(ids([{ ...row, home_division: "ii", away_division: "fcs" }])).toEqual(["1003"]);
  });
  test("newest first, and never more than one refresh should read", () => {
    const start = Date.parse("2025-09-06T19:00:00.000Z");
    const many = Array.from({ length: LIVE_BOX_GAMES + 5 }, (_, i) => ({
      ...schedule[0],
      game_id: String(5000 + i),
      start_date: new Date(start + i * 60_000).toISOString(),
    }));
    const pending = pendingBoxes(many, new Set(), NEXT_MORNING);
    expect(pending).toHaveLength(LIVE_BOX_GAMES);
    expect(pending[0].gameId).toBe(String(5000 + LIVE_BOX_GAMES + 4));
  });
});

describe("a game summary as box score rows", () => {
  test("the rows are the files' own: the season models exactly the same", () => {
    const box = summaryBox(summaryOf("1001"), OPENER)!;
    expect(box.players).toHaveLength(playerBoxRows.filter((row) => row.game_id === "1001").length);
    expect(box.teams).toEqual(teamBox.filter((row) => row.game_id === "1001"));
    const playerBox = aggregatePlayerBox(toColumns(without(playerBoxRows, "1001")));
    aggregatePlayerBox(liveColumns(box.players), playerBox);
    const filled = modelSeason(
      cfbFixture({ playerBox, teamBox: [...without(teamBox, "1001"), ...box.teams] }),
    );
    expect(filled).toEqual(modelSeason(cfbFixture()));
    expect(filled.games.find((game) => game.gameId === "1001")!.boxScore).toBe(true);
  });
  test("a category repeats a column name without one overwriting the other", () => {
    const box = summaryBox(
      {
        boxscore: {
          players: [
            {
              team: { id: "1" },
              statistics: [
                {
                  name: "passing",
                  keys: ["completions/passingAttempts", "interceptions"],
                  athletes: [
                    { athlete: { id: "101", displayName: "Ann Passer" }, stats: ["20/30", "1"] },
                  ],
                },
                {
                  name: "interceptions",
                  keys: ["interceptions", "interceptionYards"],
                  athletes: [
                    { athlete: { id: "102", displayName: "Bo Safety" }, stats: ["2", "31"] },
                    // The team's own line is no athlete; the model skips its id.
                    { athlete: { id: "-1", displayName: "Team" }, stats: ["0", "0"] },
                    { stats: ["1", "0"] },
                  ],
                },
              ],
            },
          ],
        },
      },
      OPENER,
    )!;
    expect(box.players).toEqual([
      {
        game_id: "1001",
        team_id: "1",
        athlete_id: "101",
        athlete_name: "Ann Passer",
        category: "passing",
        "completions/passingAttempts": "20/30",
        interceptions: "1",
      },
      {
        game_id: "1001",
        team_id: "1",
        athlete_id: "102",
        athlete_name: "Bo Safety",
        category: "interceptions",
        interceptions: "2",
        interceptionYards: "31",
      },
      {
        game_id: "1001",
        team_id: "1",
        athlete_id: "-1",
        athlete_name: "Team",
        category: "interceptions",
        interceptions: "0",
        interceptionYards: "0",
      },
    ]);
    const totals = aggregatePlayerBox(liveColumns(box.players));
    expect([...totals.players.keys()]).toEqual(["101", "102"]);
    expect(totals.players.get("101")!.stats.passing).toMatchObject({ cmp: 20, att: 30, int: 1 });
    expect(totals.players.get("102")!.stats.interceptions).toMatchObject({ int: 2, yds: 31 });
  });
  test("no box score yet, or another game's teams, is no box score", () => {
    expect(summaryBox({}, OPENER)).toBeNull();
    expect(summaryBox({ boxscore: { players: [], teams: [] } }, OPENER)).toBeNull();
    expect(
      summaryBox({ boxscore: { teams: [{ team: { id: "1" }, statistics: [] }] } }, OPENER),
    ).toBeNull();
    expect(summaryBox(summaryOf("1001"), { ...OPENER, awayId: "3" })).toBeNull();
    expect(summaryBox(summaryOf("1001"), OPENER)).not.toBeNull();
  });
});

describe("filling an acquisition", () => {
  const json = (value: unknown) =>
    new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
  const espn = (answer: (event: string) => Response) =>
    fetchMock().mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      expect(url.hostname).toBe("site.api.espn.com");
      expect(url.pathname).toMatch(/\/college-football\/summary$/);
      expect(init?.credentials).toBe("omit");
      return answer(url.searchParams.get("event") ?? "");
    });
  const acquired = () => ({
    playerBox: aggregatePlayerBox(toColumns(without(playerBoxRows, "1001"))),
    teamBox: without(teamBox, "1001"),
  });
  test("a game the weekly files lack is read from its summary and modeled like any other", async () => {
    const { playerBox, teamBox: teams } = acquired();
    const fetcher = espn((event) =>
      event === "1001" ? json(summaryOf("1001")) : new Response("{}", { status: 404 }),
    );
    const live = await withSdv(fetcher, undefined, () =>
      fillLiveBoxes(schedule, playerBox, teams, NEXT_MORNING),
    );
    // The placeholder listing of the same game has no summary of its own.
    expect(live).toEqual({ pending: 2, filled: 1 });
    expect(modelSeason(cfbFixture({ playerBox, teamBox: teams }))).toEqual(
      modelSeason(cfbFixture()),
    );
  });
  test("a game the files cover is never asked for, and its lines never doubled", async () => {
    const playerBox = aggregatePlayerBox(toColumns(playerBoxRows));
    const teams = [...teamBox];
    const fetcher = espn(() => json(summaryOf("1001")));
    const live = await withSdv(fetcher, undefined, () =>
      fillLiveBoxes(without(schedule, "77"), playerBox, teams, NEXT_MORNING),
    );
    expect(live).toEqual({ pending: 0, filled: 0 });
    expect(fetcher).not.toHaveBeenCalled();
    expect(teams).toEqual(teamBox);
  });
  test("a summary that cannot be read leaves the season publishable", async () => {
    const { playerBox, teamBox: teams } = acquired();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const live = await withSdv(
        espn(() => new Response("upstream is down", { status: 500 })),
        undefined,
        () => fillLiveBoxes(without(schedule, "77"), playerBox, teams, NEXT_MORNING),
      );
      expect(live).toEqual({ pending: 1, filled: 0 });
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
    const model = modelSeason(cfbFixture({ playerBox, teamBox: teams }));
    expect(model.games.find((game) => game.gameId === "1001")!.boxScore).toBe(false);
  });
});
