import { describe, expect, test } from "vite-plus/test";
import {
  boxScoreRows,
  easternDate,
  historicalSchedule,
  historicalTeamRows,
  linkRosterAthletes,
  overlayScores,
  PENDING_BOX_SCORES,
  pendingBoxScores,
  scoreboardDigestInput,
  scoreboardEvents,
  type EspnEvent,
  type HistoricalGame,
} from "../../../convex/sdv/espn_rows";
import {
  franchiseAbbreviation,
  franchiseCode,
  franchiseId,
  franchisesIn,
} from "../../../src/lib/football/franchises";
import { buildSeason, type SeasonInput, type SourceRow } from "../../../convex/nflverse/model";

const event = (
  id: string,
  date: string,
  home: [string, string],
  away: [string, string],
  season = 1994,
  type = 2,
  status = "STATUS_FINAL",
  week?: number,
) => ({
  id,
  date,
  season: { year: season, type },
  ...(week ? { week: { number: week } } : {}),
  status: { type: { name: status, completed: status === "STATUS_FINAL" } },
  competitions: [
    {
      competitors: [
        { homeAway: "home", score: home[1], team: { id: home[0] } },
        { homeAway: "away", score: away[1], team: { id: away[0] } },
      ],
    },
  ],
});

describe("franchise crosswalk", () => {
  test("a code means the franchise that used it that season", () => {
    expect(franchiseId("STL", 1987)).toBe("22"); // Cardinals
    expect(franchiseId("STL", 1995)).toBe("14"); // Rams
    expect(franchiseId("STL", 1990)).toBeNull(); // nobody
    expect(franchiseId("BAL", 1983)).toBe("11"); // Colts
    expect(franchiseId("BAL", 1996)).toBe("33"); // Ravens
    expect(franchiseId("HOU", 1985)).toBe("10"); // Oilers, never the Texans
    expect(franchiseId("bos", 1970)).toBe("17");
    expect(franchiseId("RAI", 1990)).toBe("13");
    expect(franchiseId("PHO", 1988)).toBe("22");
  });
  test("a present-day code is accepted only for a franchise active that season", () => {
    expect(franchiseId("LA", 1994)).toBe("14");
    expect(franchiseId("LV", 1985)).toBe("13");
    expect(franchiseId("HOU", 1998)).toBeNull(); // the Texans began in 2002
    expect(franchiseId("CAR", 1990)).toBeNull();
    expect(franchiseId("CLE", 1997)).toBeNull(); // no Browns team 1996–1998
    expect(franchiseId("NE", 1969)).toBeNull();
    expect(franchiseId("NE", 1999)).toBeNull();
  });
  test("codes and franchises are a bijection in every season", () => {
    for (let season = 1970; season <= 1998; season++) {
      const league = franchisesIn(season);
      expect(new Set(league.map(([id]) => id)).size, String(season)).toBe(league.length);
      expect(new Set(league.map(([, code]) => code)).size, String(season)).toBe(league.length);
      for (const [id, code] of league) {
        expect(franchiseId(code, season)).toBe(id);
        expect(franchiseCode(id, season)).toBe(code);
        expect(franchiseAbbreviation(id)).toMatch(/^[A-Z]{2,3}$/);
      }
    }
    expect(franchisesIn(1970)).toHaveLength(26);
    expect(franchisesIn(1976)).toHaveLength(28);
    expect(franchisesIn(1995)).toHaveLength(30);
    expect(franchisesIn(1996)).toHaveLength(30);
  });
});

describe("scoreboard events", () => {
  test("Eastern calendar day, with midnight meaning date-only", () => {
    expect(easternDate("1994-09-04T04:00Z")).toEqual({
      day: "1994-09-04",
      time: null,
    });
    expect(easternDate("1994-12-11T05:00Z")).toEqual({
      day: "1994-12-11",
      time: null,
    });
    // A night kickoff is still the previous Eastern day.
    expect(easternDate("2026-09-11T00:20Z")).toEqual({
      day: "2026-09-10",
      time: "20:20",
    });
    expect(() => easternDate("soon")).toThrow("ESPN_INVALID_DATE");
  });
  test("only the requested season's games; a scoreless final is a missing result", () => {
    const events = scoreboardEvents(
      {
        events: [
          event("1", "1994-09-04T04:00Z", ["2", "3"], ["20", "23"]),
          event("2", "1994-09-05T04:00Z", ["25", "0"], ["13", "0"]),
          event("3", "1994-01-09T05:00Z", ["9", "28"], ["8", "24"], 1993, 3),
          event("4", "1994-09-11T04:00Z", ["6", ""], ["10", ""], 1994, 2, "STATUS_SCHEDULED"),
          { id: "5", date: "1994-09-11T04:00Z", competitions: [] }, // no season at all
          // An undecided playoff slot names no team yet.
          event("6", "1995-01-08T05:00Z", ["-1", ""], ["9", ""], 1994, 3, "STATUS_SCHEDULED"),
        ],
      },
      1994,
    );
    expect(events.map((e) => e.id)).toEqual(["1", "2", "4"]);
    expect(events[0]).toMatchObject({
      day: "1994-09-04",
      time: null,
      type: 2,
      week: null,
      completed: true,
      home: { id: "2", score: 3 },
      away: { id: "20", score: 23 },
    });
    expect(events[1]).toMatchObject({
      completed: false,
      status: "STATUS_RESULT_UNRECORDED",
      home: { score: null },
      away: { score: null },
    });
    expect(events[2]).toMatchObject({
      completed: false,
      home: { score: null },
    });
  });
  test("a malformed event fails closed", () => {
    expect(() =>
      scoreboardEvents(
        {
          events: [
            {
              id: "1",
              date: "1994-09-04T04:00Z",
              season: { year: 1994, type: 2 },
            },
          ],
        },
        1994,
      ),
    ).toThrow("ESPN_EVENT_MALFORMED");
  });
});

const played = (
  id: string,
  day: string,
  home: string,
  away: string,
  type: 2 | 3 = 2,
  score: [number | null, number | null] = [21, 14],
): EspnEvent => ({
  id,
  day,
  time: null,
  season: 1994,
  type,
  week: null,
  status: score[0] === null ? "STATUS_RESULT_UNRECORDED" : "STATUS_FINAL",
  completed: score[0] !== null,
  home: { id: home, score: score[0] },
  away: { id: away, score: score[1] },
});

describe("historical schedule", () => {
  test("weeks follow the calendar, rounds continue after the regular season", () => {
    const { rows, games } = historicalSchedule(
      [
        played("11", "1994-09-04", "2", "20"), // Sunday, week 1
        played("12", "1994-09-05", "25", "13", 2, [null, null]), // Monday, week 1
        played("21", "1994-09-11", "20", "2"), // week 2
        played("22", "1994-09-11", "13", "25"),
        played("41", "1994-09-25", "2", "25"), // week 4 after an idle week
        played("42", "1994-09-25", "20", "13"),
        played("91", "1994-12-31", "9", "8", 3), // first round
        played("92", "1995-01-29", "25", "24", 3), // title game after a gap
        played("99", "1995-02-05", "31", "32", 3), // all-star sides
      ],
      1994,
    );
    expect(games.map((g) => g.gameId)).toEqual([
      "1994_01_NYJ_BUF",
      "1994_01_RAI_SF",
      "1994_02_BUF_NYJ",
      "1994_02_SF_RAI",
      "1994_04_SF_BUF",
      "1994_04_RAI_NYJ",
      "1994_05_DET_GB",
      "1994_06_SD_SF",
    ]);
    expect(rows[1]).toMatchObject({
      game_type: "REG",
      week: "1",
      home_team: "SF",
      away_team: "RAI",
      gameday: "1994-09-05",
      gametime: "",
      home_score: "",
      away_score: "",
      espn: "12",
      status: "Result not recorded by ESPN",
    });
    expect(rows[6]).toMatchObject({
      game_type: "POST",
      week: "5",
      home_score: "21",
    });
    expect(rows[0].status).toBeUndefined();
  });
  test("a club playing twice in one week is a corrupt season, never published", () => {
    expect(() =>
      historicalSchedule(
        [played("1", "1994-09-04", "2", "20"), played("2", "1994-09-05", "2", "25")],
        1994,
      ),
    ).toThrow("ESPN_SCHEDULE_INTEGRITY:1994");
  });
  test("a club with more games than its peers is a corrupt season", () => {
    expect(() =>
      historicalSchedule(
        [
          played("1", "1994-09-04", "2", "20"),
          played("2", "1994-09-04", "25", "13"),
          played("3", "1994-09-11", "2", "25"),
          played("4", "1994-09-18", "2", "9"),
        ],
        1994,
      ),
    ).toThrow("ESPN_SCHEDULE_INTEGRITY:1994");
  });
  test("mislabelled dates and other seasons are not this season's games", () => {
    expect(
      historicalSchedule(
        [played("1", "1994-09-04", "2", "20"), played("2", "1982-09-12", "25", "13")],
        1994,
      ).games,
    ).toHaveLength(1);
    expect(() => historicalSchedule([], 1999)).toThrow("ESPN_SEASON_OUTSIDE_FRANCHISE_ERA");
  });
});

describe("season teams", () => {
  const team = (id: string, displayName: string, abbreviation: string) => ({
    id,
    displayName,
    abbreviation,
    color: "2F95DD",
    alternateColor: "001532",
  });
  test("names are the season's own; ESPN and the crosswalk must agree", () => {
    const league = franchisesIn(1985).map(([id]) => team(id, `Team ${id}`, "tm"));
    league[league.findIndex((t) => t.id === "10")] = team("10", "Houston Oilers", "TEN");
    const rows = historicalTeamRows([...league, team("31", "AFC", "AFC")], 1985);
    expect(rows).toHaveLength(28);
    expect(rows.find((row) => row.team_abbr === "HOU")).toEqual({
      season: "1985",
      team_abbr: "HOU",
      team_name: "Houston Oilers",
      team_conf: "",
      team_division: "",
      // Today's Titans mark is not the Oilers'; the name stands alone.
      team_logo_espn: "",
      team_color: "2F95DD",
      team_color2: "001532",
    });
    // The franchise's mark, never one derived from a season's reused abbreviation.
    expect(rows.find((row) => row.team_abbr === "BUF")!.team_logo_espn).toBe(
      "https://a.espncdn.com/i/teamlogos/nfl/500/buf.png",
    );
    expect(rows.find((row) => row.team_abbr === "RAI")!.team_logo_espn).toBe(
      "https://a.espncdn.com/i/teamlogos/nfl/500/lv.png",
    );
    expect(() => historicalTeamRows(league.slice(1), 1985)).toThrow("ESPN_FRANCHISE_MISMATCH:1985");
    expect(() => historicalTeamRows([...league, league[0]], 1985)).toThrow("ESPN_DUPLICATE_TEAM");
  });
});

const game: HistoricalGame = {
  eventId: "131003002",
  gameId: "1993_05_NYG_BUF",
  season: 1993,
  type: "REG",
  week: 5,
  home: "BUF",
  away: "NYG",
};
const athlete = (id: string, firstName: string, lastName: string, stats: string[]) => ({
  athlete: {
    id,
    firstName,
    lastName,
    displayName: `${firstName} Middle ${lastName}`,
  },
  stats,
});
const summary = {
  boxscore: {
    players: [
      {
        team: { id: "19" },
        statistics: [
          {
            name: "passing",
            keys: [
              "completions/passingAttempts",
              "passingYards",
              "yardsPerPassAttempt",
              "passingTouchdowns",
              "interceptions",
              "sacks-sackYardsLost",
              "QBRating",
            ],
            athletes: [
              athlete("6488", "Phil", "Simms", ["12/28", "160", "5.7", "2", "3", "2-7", "45.8"]),
            ],
          },
          {
            name: "receiving",
            keys: ["receptions", "receivingYards", "receivingTouchdowns", "receivingTargets"],
            athletes: [
              athlete("6590", "Dave", "Meggett", ["2", "37", "0", "0"]),
              athlete("77", "Mark", "Jackson", ["5", "80", "1", "0"]),
              { stats: ["1", "9", "0", "0"] }, // a team line names no athlete
            ],
          },
          {
            name: "rushing",
            keys: ["rushingAttempts", "rushingYards", "yardsPerRushAttempt", "rushingTouchdowns"],
            athletes: [athlete("6590", "Dave", "Meggett", ["4", "11", "2.8", "0"])],
          },
          {
            name: "scoring",
            keys: ["points"],
            athletes: [athlete("6590", "Dave", "Meggett", ["6"])],
          },
        ],
      },
      {
        team: { id: "2" },
        statistics: [
          {
            name: "defensive",
            keys: ["totalTackles", "soloTackles", "sacks", "tacklesForLoss", "passesDefended"],
            athletes: [
              athlete("7014", "Carlton", "Bailey", ["13", "11", "1", "0", "0"]),
              athlete("7015", "Bruce", "Smith", ["4", "3", "2", "0", "0"]),
            ],
          },
          {
            name: "kicking",
            keys: [
              "fieldGoalsMade/fieldGoalAttempts",
              "fieldGoalPct",
              "extraPointsMade/extraPointAttempts",
            ],
            athletes: [athlete("6572", "Steve", "Christie", ["1/2", "50.0", "2/2"])],
          },
        ],
      },
    ],
  },
};

describe("box scores", () => {
  const box = boxScoreRows(summary, game);
  test("one weekly row per athlete; paired cells split; untracked charting is unknown", () => {
    expect(box.playerStats.map((row) => row.player_id)).toEqual([
      "espn-6488",
      "espn-6572",
      "espn-6590",
      "espn-7014",
      "espn-7015",
      "espn-77",
    ]);
    expect(box.playerStats[0]).toEqual({
      season: "1993",
      season_type: "REG",
      week: "5",
      game_id: "1993_05_NYG_BUF",
      team: "NYG",
      opponent_team: "BUF",
      player_id: "espn-6488",
      espn_id: "6488",
      player_display_name: "Phil Simms",
      first_name: "Phil",
      last_name: "Simms",
      completions: "12",
      attempts: "28",
      passing_yards: "160",
      passing_tds: "2",
      passing_interceptions: "3",
      sacks_suffered: "2",
      sack_yards_lost: "7",
    });
    const meggett = box.playerStats.find((row) => row.espn_id === "6590")!;
    expect(meggett).toMatchObject({
      receptions: "2",
      receiving_yards: "37",
      carries: "4",
    });
    // Every receiver shows 0 targets in a 1993 game: not tracked, so not recorded.
    expect(Object.hasOwn(meggett, "targets")).toBe(false);
    const bailey = box.playerStats.find((row) => row.espn_id === "7014")!;
    expect(bailey).toMatchObject({ def_tackles_solo: "11", def_sacks: "1" });
    expect(Object.hasOwn(bailey, "def_tackles_for_loss")).toBe(false);
    expect(Object.hasOwn(bailey, "def_pass_defended")).toBe(false);
    expect(box.playerStats.find((row) => row.espn_id === "6572")).toMatchObject({
      fg_made: "1",
      fg_att: "2",
      pat_made: "2",
      pat_att: "2",
    });
  });
  test("team totals are the sum of the players' lines", () => {
    expect(box.teamStats).toEqual([
      {
        season: "1993",
        season_type: "REG",
        week: "5",
        game_id: "1993_05_NYG_BUF",
        team: "BUF",
        opponent_team: "NYG",
        fg_made: "1",
        fg_att: "2",
        pat_made: "2",
        pat_att: "2",
        def_tackles_solo: "14",
        def_sacks: "3",
      },
      expect.objectContaining({
        team: "NYG",
        passing_yards: "160",
        receptions: "7",
        receiving_yards: "117",
        receiving_tds: "1",
        carries: "4",
      }),
    ]);
  });
  test("a recorded charting statistic stays recorded", () => {
    const modern = structuredClone(summary);
    modern.boxscore.players[0].statistics[1].athletes[0].stats = ["2", "37", "0", "4"];
    const rows = boxScoreRows(modern, game).playerStats;
    expect(rows.find((row) => row.espn_id === "6590")!.targets).toBe("4");
    expect(rows.find((row) => row.espn_id === "77")!.targets).toBe("0");
  });
  test("a box score for other teams is refused", () => {
    expect(() => boxScoreRows(summary, { ...game, home: "MIA" })).toThrow("ESPN_BOX_TEAM_MISMATCH");
  });
});

const roster = (team: string, first: string, last: string, extra: SourceRow = {}): SourceRow => ({
  season: "1993",
  team,
  full_name: `${first} ${last}`,
  first_name: first,
  last_name: last,
  gsis_id: "",
  espn_id: "",
  ...extra,
});
const boxAthlete = (espnId: string, first: string, last: string, team: string) => ({
  espnId,
  first,
  last,
  team,
});

describe("roster athlete links", () => {
  test("links only a unique name on the same franchise in the same season", () => {
    const rosters = [
      roster("NYG", "Phil", "Simms", { gsis_id: "00-0014922" }),
      roster("NYG", "Mark", "Jackson", {
        source_record_id: "roster-aaaaaaaaaaaaaaaaaaaa",
      }),
      roster("BUF", "Mark", "Jackson", { gsis_id: "00-0000002" }), // another club's Mark Jackson
      roster("NYG", "John", "Smith", { gsis_id: "00-0000003" }),
      roster("NYG", "John", "Smith", { gsis_id: "00-0000004" }), // two candidates
      roster("NYG", "Lone", "Player"), // no identity of its own to attach to
    ];
    const result = linkRosterAthletes(
      rosters,
      [],
      [
        boxAthlete("6488", "Phil", "Simms", "NYG"),
        boxAthlete("77", "Mark", "Jackson", "NYG"),
        boxAthlete("88", "John", "Smith", "NYG"),
        boxAthlete("99", "Lone", "Player", "NYG"),
        boxAthlete("55", "Nobody", "Listed", "NYG"),
      ],
      1993,
    );
    expect(result.rosters.map((row) => row.espn_id)).toEqual(["6488", "77", "", "", "", ""]);
    expect(result).toMatchObject({ linked: 2, unlinked: 3 });
    // Inputs are never mutated.
    expect(rosters[0].espn_id).toBe("");
  });
  test("an existing crosswalk is left alone; accents and punctuation do not split a name", () => {
    const result = linkRosterAthletes(
      [
        roster("NYG", "Phil", "Simms", { gsis_id: "00-0014922" }),
        roster("NYG", "D.J.", "O'Néal", { gsis_id: "00-0000009" }),
      ],
      [{ gsis_id: "00-0014922", espn_id: "6488" }],
      [boxAthlete("6488", "Phil", "Simms", "NYG"), boxAthlete("12", "DJ", "ONeal", "NYG")],
      1993,
    );
    expect(result.rosters.map((row) => row.espn_id)).toEqual(["", "12"]);
    expect(result).toMatchObject({ linked: 1, unlinked: 0 });
  });
  test("a traded player's records share one athlete; two identified people never do", () => {
    const local = linkRosterAthletes(
      [
        roster("NYG", "Tra", "Ded", {
          source_record_id: "roster-aaaaaaaaaaaaaaaaaaaa",
        }),
        roster("BUF", "Tra", "Ded", {
          source_record_id: "roster-bbbbbbbbbbbbbbbbbbbb",
        }),
      ],
      [],
      [boxAthlete("7", "Tra", "Ded", "NYG"), boxAthlete("7", "Tra", "Ded", "BUF")],
      1993,
    );
    expect(local.rosters.map((row) => row.espn_id)).toEqual(["7", "7"]);
    const identified = linkRosterAthletes(
      [
        roster("NYG", "Tra", "Ded", { gsis_id: "00-0000001" }),
        roster("BUF", "Tra", "Ded", { gsis_id: "00-0000002" }),
      ],
      [],
      [boxAthlete("7", "Tra", "Ded", "NYG"), boxAthlete("7", "Tra", "Ded", "BUF")],
      1993,
    );
    expect(identified.rosters.filter((row) => row.espn_id === "7")).toHaveLength(1);
  });
});

describe("ESPN statistics in the season model", () => {
  const input = (rosters: SourceRow[], players: SourceRow[] = []): SeasonInput => ({
    season: 1993,
    retrievedAt: "2026-11-24T00:00:00.000Z",
    teams: [
      { season: "1993", team_abbr: "NYG", team_name: "New York Giants" },
      { season: "1993", team_abbr: "BUF", team_name: "Buffalo Bills" },
    ],
    players,
    rosters,
    schedules: [
      {
        season: "1993",
        game_id: game.gameId,
        game_type: "REG",
        week: "5",
        home_team: "BUF",
        away_team: "NYG",
        gameday: "1993-10-03",
        gametime: "",
        home_score: "17",
        away_score: "14",
        espn: game.eventId,
      },
    ],
    playerStats: boxScoreRows(summary, game).playerStats,
    teamStats: boxScoreRows(summary, game).teamStats,
    sources: [],
  });
  test("athletes resolve through the crosswalk; an unknown athlete keeps an ESPN identity", () => {
    const linked = linkRosterAthletes(
      [
        roster("NYG", "Dave", "Meggett", {
          gsis_id: "00-0011111",
          position: "RB",
        }),
        roster("BUF", "Bruce", "Smith", {
          source_record_id: "roster-cccccccccccccccccccc",
          position: "DE",
        }),
      ],
      [
        {
          gsis_id: "00-0014922",
          espn_id: "6488",
          display_name: "Phil Simms",
          position: "QB",
        },
      ],
      boxScoreRows(summary, game).athletes,
      1993,
    ).rosters;
    const result = buildSeason(
      input(linked, [
        {
          gsis_id: "00-0014922",
          espn_id: "6488",
          display_name: "Phil Simms",
          position: "QB",
        },
      ]),
    );
    const byId = new Map(result.players.map((player) => [player.id, player]));
    // NFLverse's own crosswalk, a same-season roster link, a roster-local record
    // promoted to its ESPN identity, and an athlete no record names.
    expect(byId.get("00-0014922")).toMatchObject({
      name: "Phil Simms",
      passingYards: 160,
      games: 1,
    });
    expect(byId.get("00-0011111")).toMatchObject({
      position: "RB",
      receivingYards: 37,
      rushingYards: 11,
    });
    expect(byId.get("espn-7015")).toMatchObject({
      name: "Bruce Smith",
      position: "DE",
      team: "2",
    });
    expect(byId.get("espn-7014")).toMatchObject({
      name: "Carlton Bailey",
      position: "UNK",
    });
    expect(byId.get("00-0011111")!.targets).toBeNull();
    expect(result.unattributed).toEqual([]);
    expect(result.aliases).toContainEqual({
      kind: "player",
      alias: "espn-6488",
      target: "00-0014922",
    });
    expect(result.aliases).toContainEqual({
      kind: "game",
      alias: "131003002",
      target: game.gameId,
    });
    expect(result.teams.map((team) => [team.team.id, team.team.name])).toEqual([
      ["19", "New York Giants"],
      ["2", "Buffalo Bills"],
    ]);
    expect(result.season.coverage.find((c) => c.seasonType === 2)).toMatchObject({
      importedGames: 1,
      gamesWithBoxscore: 1,
    });
  });
  test("an athlete two NFLverse players claim is never attributed to either", () => {
    const result = buildSeason(
      input(
        [],
        [
          {
            gsis_id: "00-0000001",
            espn_id: "6488",
            display_name: "One",
            last_season: "1993",
          },
          {
            gsis_id: "00-0000002",
            espn_id: "6488",
            display_name: "Two",
            last_season: "1993",
          },
        ],
      ),
    );
    expect(result.players.find((player) => player.passingYards === 160)).toBeUndefined();
    expect(result.unattributed).toContainEqual(
      expect.objectContaining({
        sourcePlayerId: "espn-6488",
        reasons: ["invalid-player-id"],
      }),
    );
  });
});

describe("current-season overlay", () => {
  const schedule = (
    id: string,
    espn: string,
    home: string,
    away: string,
    score = "",
  ): SourceRow => ({
    season: "2026",
    game_id: id,
    game_type: "REG",
    week: "11",
    home_team: home,
    away_team: away,
    gameday: "2026-11-22",
    home_score: score,
    away_score: score,
    espn,
  });
  const final = (id: string, home: string, away: string, status = "STATUS_FINAL"): EspnEvent => ({
    id,
    day: "2026-11-22",
    time: "13:00",
    season: 2026,
    type: 2,
    week: 11,
    status,
    completed: status === "STATUS_FINAL",
    home: { id: home, score: status === "STATUS_FINAL" ? 27 : null },
    away: { id: away, score: status === "STATUS_FINAL" ? 20 : null },
  });
  test("fills only an unpublished result for the same game and the same sides", () => {
    const rows = [
      schedule("2026_11_KC_BUF", "401", "BUF", "KC"),
      schedule("2026_11_DAL_PHI", "402", "PHI", "DAL", "31"), // already published
      schedule("2026_11_SF_SEA", "403", "SEA", "SF"), // ESPN lists the sides reversed
      schedule("2026_11_NYJ_NE", "404", "NE", "NYJ"), // postponed
      schedule("2026_11_LV_DEN", "405", "DEN", "LV"), // still scheduled
      { ...schedule("2025_11_KC_BUF", "401", "BUF", "KC"), season: "2025" },
    ];
    const { schedules, filled } = overlayScores(
      rows,
      [
        final("401", "2", "12"),
        final("402", "21", "6"),
        final("403", "25", "26"),
        final("404", "17", "20", "STATUS_POSTPONED"),
        final("405", "7", "13", "STATUS_SCHEDULED"),
      ],
      2026,
    );
    expect(filled).toBe(1);
    expect(schedules[0]).toMatchObject({ home_score: "27", away_score: "20" });
    expect(schedules[1]).toBe(rows[1]);
    expect(schedules[2]).toBe(rows[2]);
    expect(schedules[3]).toMatchObject({ home_score: "", status: "Postponed" });
    expect(schedules[4]).toBe(rows[4]);
    expect(schedules[5]).toBe(rows[5]);
  });
  const weekly = (gameId: string, team: string, extra: SourceRow = {}): SourceRow => ({
    season: "2026",
    season_type: "REG",
    week: "11",
    game_id: gameId,
    team,
    player_id: "00-0000001",
    ...extra,
  });
  test("a final game the weekly statistics do not hold is waiting for its box score", () => {
    const rows = [
      schedule("2026_11_KC_BUF", "401", "BUF", "KC", "27"),
      schedule("2026_11_DAL_PHI", "402", "PHI", "DAL", "31"), // the release has it
      schedule("2026_11_SF_SEA", "403", "SEA", "SF", "20"), // ESPN lists the sides reversed
      schedule("2026_11_LV_DEN", "405", "DEN", "LV"), // no result yet
      schedule("2026_11_NYJ_NE", "406", "NE", "NYJ", "13"), // ESPN has not called it final
      schedule("2026_11_MIA_ATL", "", "ATL", "MIA", "10"), // no ESPN game to ask
      schedule("2026_11_GB_CHI", "408", "CHI", "GB", "24"), // older rows name week and team only
      { ...schedule("2026_00_HOU_TB", "409", "TB", "HOU", "7"), game_type: "PRE" },
      { ...schedule("2025_11_KC_BUF", "401", "BUF", "KC", "27"), season: "2025" },
    ];
    const pending = pendingBoxScores(
      rows,
      [
        weekly("2026_11_DAL_PHI", "PHI"),
        weekly("", "GB"),
        // Another season's rows never cover this season's game.
        weekly("2026_11_KC_BUF", "BUF", { season: "2025" }),
      ],
      [
        final("401", "2", "12"),
        final("402", "21", "6"),
        final("403", "25", "26"),
        final("405", "7", "13", "STATUS_SCHEDULED"),
        final("406", "17", "20", "STATUS_IN_PROGRESS"),
        final("408", "3", "9"),
        final("409", "27", "34"),
      ],
      2026,
    );
    expect(pending).toEqual([
      {
        eventId: "401",
        gameId: "2026_11_KC_BUF",
        season: 2026,
        type: "REG",
        week: 11,
        home: "BUF",
        away: "KC",
        homeId: "2",
        awayId: "12",
      },
    ]);
  });
  test("the newest games are read first, and no more than two weeks of them", () => {
    const rows: SourceRow[] = [];
    const events: EspnEvent[] = [];
    for (let i = 0; i < PENDING_BOX_SCORES + 3; i++) {
      const id = String(500 + i);
      rows.push({ ...schedule(`2026_11_KC_BUF_${i}`, id, "BUF", "KC", "27") });
      events.push({
        ...final(id, "2", "12"),
        day: `2026-11-${String(1 + (i % 28)).padStart(2, "0")}`,
      });
    }
    const pending = pendingBoxScores(rows, [], events, 2026);
    expect(pending).toHaveLength(PENDING_BOX_SCORES);
    expect(pending[0].eventId).toBe("527"); // 2026-11-28, the latest day
  });
  test("a summary of the season in progress is read in the schedule's own team codes", () => {
    const game = pendingBoxScores(
      [schedule("2026_11_KC_BUF", "401", "BUF", "KC", "27")],
      [],
      [final("401", "2", "12")],
      2026,
    )[0];
    const line = (id: string, first: string, last: string, yards: string) => ({
      athlete: { id, firstName: first, lastName: last },
      stats: [yards],
    });
    const side = (teamId: string, athlete: ReturnType<typeof line>) => ({
      team: { id: teamId },
      statistics: [{ name: "rushing", keys: ["rushingYards"], athletes: [athlete] }],
    });
    const live = {
      boxscore: {
        players: [
          side("2", line("31", "James", "Cook", "88")),
          side("12", line("32", "Isiah", "Pacheco", "61")),
        ],
      },
    };
    // Outside 1970–1998 the franchise registry names no code: the default refuses.
    expect(() => boxScoreRows(live, game)).toThrow("ESPN_BOX_TEAM_MISMATCH");
    const box = boxScoreRows(live, game, (id) =>
      id === game.homeId ? game.home : id === game.awayId ? game.away : null,
    );
    expect(
      box.playerStats.map((row) => [row.player_id, row.team, row.opponent_team, row.rushing_yards]),
    ).toEqual([
      ["espn-31", "BUF", "KC", "88"],
      ["espn-32", "KC", "BUF", "61"],
    ]);
    expect(box.playerStats[0]).toMatchObject({
      season: "2026",
      season_type: "REG",
      week: "11",
      game_id: "2026_11_KC_BUF",
    });
    expect(box.teamStats.map((row) => [row.team, row.rushing_yards])).toEqual([
      ["BUF", "88"],
      ["KC", "61"],
    ]);
  });
  test("the digest changes only when a result or cancellation does", () => {
    const before = scoreboardDigestInput([
      final("401", "2", "12"),
      final("405", "7", "13", "STATUS_SCHEDULED"),
    ]);
    expect(
      scoreboardDigestInput([
        final("405", "7", "13", "STATUS_IN_PROGRESS"),
        final("401", "2", "12"),
      ]),
    ).toBe(before);
    expect(scoreboardDigestInput([final("401", "2", "12"), final("405", "7", "13")])).not.toBe(
      before,
    );
  });
});
