import { describe, expect, test } from "vite-plus/test";
import {
  cfbFixture,
  playerBoxRows,
  rankingsPage,
  schedule,
  toColumns,
} from "../../fixtures/cfb-season";
import {
  aggregatePlayerBox,
  compareStandings,
  conferenceGameIds,
  dedupeGames,
  modelPoll,
  modelSeason,
  toNumber,
  toPair,
} from "../../../convex/cfb/model";

const model = modelSeason(cfbFixture({ poll: modelPoll(rankingsPage) }));
const team = (id: string) => model.teams.find((t) => t.teamId === id)!;
const player = (id: string) => model.players.find((p) => p.playerId === id)!;
const axis = (id: string, key: string) => player(id).spider.find((a) => a.key === key)!;
const record = (wins: number, losses: number, ties = 0) => ({
  wins,
  losses,
  ties,
});

describe("value coercion", () => {
  test("unparseable statistics are unknown, never zero", () => {
    expect(toNumber("12")).toBe(12);
    expect(toNumber("-5")).toBe(-5);
    expect(toNumber("1.5")).toBe(1.5);
    expect(toNumber(7)).toBe(7);
    for (const value of ["--", "", null, undefined, "12 yds", Number.NaN, {}])
      expect(toNumber(value)).toBeNull();
    expect(toPair("17/23")).toEqual([17, 23]);
    expect(toPair("7-12")).toEqual([7, 12]);
    expect(toPair("--")).toEqual([null, null]);
    expect(toPair(null)).toEqual([null, null]);
  });
});

describe("teams and records", () => {
  test("only FBS and FCS programs get a profile; lower divisions remain opponents", () => {
    expect(model.teams.map((t) => [t.teamId, t.subdivision])).toEqual([
      ["1", "fbs"],
      ["2", "fbs"],
      ["3", "fbs"],
      ["4", "fbs"],
      ["5", "fcs"],
      ["6", "fcs"],
    ]);
    const lower = team("5").schedule.find((g) => g.opponentId === "900")!;
    expect(lower).toMatchObject({
      opponent: "Division Two U",
      opponentLinked: false,
      result: "W",
    });
  });

  test("overall, conference, site and scoring records", () => {
    expect(team("1")).toMatchObject({
      overall: record(5, 0),
      conferenceRecord: record(2, 0),
      home: record(2, 0),
      away: record(1, 0),
      neutral: record(2, 0),
      pointsFor: 30 + 24 + 35 + 27 + 31,
      pointsAgainst: 10 + 17 + 7 + 20 + 28,
      games: 5,
    });
    expect(team("2")).toMatchObject({
      overall: record(1, 2),
      conferenceRecord: record(1, 1),
    });
    expect(team("3")).toMatchObject({
      overall: record(0, 2),
      conferenceRecord: record(0, 2),
    });
    expect(team("4")).toMatchObject({
      overall: record(0, 2, 1),
      conferenceRecord: record(0, 0),
    });
    expect(team("5").overall).toEqual(record(1, 0, 1));
  });

  test("a duplicated game counts once and keeps the id that has box scores", () => {
    const ids = team("1").schedule.map((g) => g.gameId);
    expect(ids).toEqual(["1001", "1003", "1004", "1007", "1008"]);
    const games = schedule.slice(0, 2).map((row) => ({
      row,
      homeId: "1",
      awayId: "2",
      id: String(row.game_id),
    }));
    expect(dedupeGames(games, new Set(["1001"])).map((g) => g.id)).toEqual(["1001"]);
    expect(dedupeGames([...games].reverse(), new Set(["1001"])).map((g) => g.id)).toEqual(["1001"]);
    // Without box scores the later, real ESPN id still wins over the placeholder.
    expect(dedupeGames(games, new Set()).map((g) => g.id)).toEqual(["1001"]);
    // The placeholder may list the teams the other way round.
    const swapped = {
      id: "78",
      homeId: "2",
      awayId: "1",
      row: { ...schedule[1], home_points: 10, away_points: 30 },
    };
    expect(dedupeGames([games[0], swapped], new Set()).map((g) => g.id)).toEqual(["1001"]);
    // The same game listed against a second id for the opponent, or under
    // another school's id: the Division I listing is the real one.
    const base = games[0].row;
    const alias = {
      id: "1002",
      homeId: "1",
      awayId: "9001",
      row: { ...base, away_division: null },
    };
    expect(dedupeGames([alias, games[0]], new Set()).map((g) => g.id)).toEqual(["1001"]);
    const lookalike = {
      id: "9999",
      homeId: "8888",
      awayId: "2",
      row: { ...base, home_division: "iii" },
    };
    expect(dedupeGames([lookalike, games[0]], new Set()).map((g) => g.id)).toEqual(["1001"]);
    expect(dedupeGames([games[0], lookalike], new Set()).map((g) => g.id)).toEqual(["1001"]);
    // A rematch weeks later, or a different score, is a different game.
    const rematch = {
      ...games[0],
      id: "1500",
      row: { ...games[0].row, start_date: "2025-12-06T19:00:00.000Z" },
    };
    const other = {
      ...games[0],
      id: "1501",
      row: { ...games[0].row, home_points: 31 },
    };
    expect(dedupeGames([games[0], rematch, other], new Set()).map((g) => g.id)).toEqual([
      "1001",
      "1500",
      "1501",
    ]);
  });

  test("conference games need the source flag AND shared membership; title games are excluded", () => {
    const flags = Object.fromEntries(team("1").schedule.map((g) => [g.gameId, g.conferenceGame]));
    expect(flags).toEqual({
      "1001": true,
      "1003": true,
      "1004": false, // flagged upstream, different conferences
      "1007": false, // labelled championship
      "1008": false, // postseason
    });
  });

  test("an unlabelled title game is recognized as a lone extra game after the final weekend", () => {
    const row = (
      id: string,
      date: string,
      home: string,
      away: string,
      notes: string | null = null,
    ) => ({
      id,
      homeId: home,
      awayId: away,
      row: {
        start_date: date,
        conference_game: true,
        season_type: "regular",
        notes,
      },
    });
    const conference = () => "League";
    const regular = [
      row("a", "2019-11-23T20:00:00Z", "1", "2"),
      row("b", "2019-11-30T20:00:00Z", "3", "4"),
      row("c", "2019-11-30T20:00:00Z", "1", "3"),
    ];
    const finale = row("t", "2019-12-07T20:00:00Z", "1", "4");
    const counts = (extra: number) =>
      new Map([
        ["1", 12 + extra],
        ["2", 12],
        ["3", 12],
        ["4", 12 + extra],
      ]);
    // Both finalists played a thirteenth game: it is the championship.
    expect([...conferenceGameIds([...regular, finale], conference, counts(1))]).toEqual([
      "a",
      "b",
      "c",
    ]);
    // A late make-up game is not an extra game, so it counts.
    expect(conferenceGameIds([...regular, finale], conference, counts(0)).has("t")).toBe(true);
    // Two games on the final date are an ordinary final weekend.
    const pair = [...regular, finale, row("u", "2019-12-07T23:00:00Z", "2", "3")];
    expect(conferenceGameIds(pair, conference, counts(1)).has("t")).toBe(true);
    // Independents have no conference record at all.
    expect(conferenceGameIds(regular, () => "FBS Independents", counts(0)).size).toBe(0);
  });

  test("unplayed and unscored games have no result and no points", () => {
    const pending = team("3").schedule.find((g) => g.gameId === "1009")!;
    expect(pending).toMatchObject({
      completed: false,
      result: null,
      pointsFor: null,
      pointsAgainst: null,
    });
    const unscored = team("6").schedule.find((g) => g.gameId === "1010")!;
    expect(unscored).toMatchObject({
      completed: true,
      result: null,
      pointsFor: null,
      conferenceGame: true,
    });
    expect(team("6")).toMatchObject({
      overall: record(0, 0),
      games: 0,
      pointsFor: 0,
    });
  });

  test("identity merges team info, ESPN teams and the schedule", () => {
    expect(team("1")).toMatchObject({
      name: "Alpha",
      mascot: "Aces",
      abbreviation: "ALP",
      logo: "https://a.espncdn.com/i/teamlogos/ncaa/500/1.png",
      color: "112233",
      alternateColor: "ffffff",
      conference: "Big Test",
      venue: "Alpha Field",
      location: "Alphaville, AL",
      rank: 1,
    });
    // Unsupported image path dropped; ESPN colour used when team info has none.
    expect(team("2")).toMatchObject({
      logo: null,
      color: "223344",
      alternateColor: "123456",
      rank: 2,
    });
    // No team-info row: name and membership come from the schedule.
    expect(team("6")).toMatchObject({
      name: "Foxtrot",
      conference: "Small Conf",
      mascot: "Foxes",
      rank: null,
    });
  });

  test("team totals cover box-score games only and keep unrecorded penalties unknown", () => {
    expect(team("1").totals).toMatchObject({
      games: 1,
      totalYards: 450,
      passYards: 250,
      rushYards: 200,
      penalties: 5,
      penaltyYards: 45,
      thirdDownConversions: 6,
      thirdDownAttempts: 12,
      yardsAllowed: 300,
      takeaways: 2,
    });
    expect(team("2").totals).toMatchObject({
      penalties: null,
      penaltyYards: null,
      turnovers: 2,
    });
    expect(team("3").totals).toBeNull();
    expect(team("1").boxScoreGames).toBe(2);
  });

  test("standings order by conference record, then overall record", () => {
    expect(model.overview.fbs.map((c) => [c.name, c.teams.map((t) => t.name)])).toEqual([
      ["Big Test", ["Alpha", "Beta", "Gamma"]],
      ["Other Conf", ["Delta"]],
    ]);
    expect(model.overview.fcs.map((c) => c.teams.map((t) => t.name))).toEqual([
      ["Echo", "Foxtrot"],
    ]);
    const base = { pointsFor: 0, pointsAgainst: 0 };
    const a = {
      ...base,
      name: "A",
      conferenceRecord: record(3, 1),
      overall: record(6, 4),
    };
    const b = {
      ...base,
      name: "B",
      conferenceRecord: record(3, 1),
      overall: record(8, 2),
    };
    const c = {
      ...base,
      name: "C",
      conferenceRecord: record(0, 0),
      overall: record(10, 0),
    };
    expect([a, b, c].sort(compareStandings).map((t) => t.name)).toEqual(["B", "A", "C"]);
    expect(model.overview).toMatchObject({ fbsGames: 7, fbsBoxScoreGames: 4 });
  });
});

describe("player statistics", () => {
  test("box-score lines sum to season totals; longs take the maximum", () => {
    expect(player("101")).toMatchObject({
      name: "Ann Passer",
      teamId: "1",
      team: "Alpha",
      position: "QB",
      group: "QB",
      groupInferred: false,
      games: 2,
      teamGames: 2,
      hometown: "Springfield, IL",
      height: 74,
      stats: {
        passing: { cmp: 30, att: 50, yds: 400, td: 4, int: 1 },
        rushing: { att: 8, yds: 15, td: 0, long: 12 },
      },
    });
    expect(player("104").stats.defense).toMatchObject({
      tackles: 8,
      solo: 5,
      sacks: 1.5,
      tfl: 2,
    });
    expect(player("104").stats.interceptions).toEqual({
      int: 1,
      yds: 20,
      td: 0,
    });
    expect(player("105").stats.kicking).toEqual({
      fgm: 2,
      fga: 3,
      long: 45,
      xpm: 3,
      xpa: 3,
      pts: 9,
    });
  });

  test("missing is absent or null, never zero", () => {
    // A category the player never appears in is absent.
    expect(Object.keys(player("101").stats).sort()).toEqual(["passing", "rushing"]);
    expect(player("102").stats.passing).toBeUndefined();
    // "--" is ignored, so the known long stands instead of becoming 0.
    expect(player("103").stats.receiving).toEqual({
      rec: 12,
      yds: 200,
      td: 3,
      long: 33,
    });
    // A column absent from the season's file is unknown.
    const columns = toColumns(playerBoxRows);
    delete columns.longRushing;
    const sparse = modelSeason(cfbFixture({ playerBox: aggregatePlayerBox(columns) }));
    expect(sparse.players.find((p) => p.playerId === "102")!.stats.rushing).toEqual({
      att: 35,
      yds: 180,
      td: 3,
      long: null,
    });
    // Roster-only players have no statistics, and unknown measurements are null.
    expect(player("106")).toMatchObject({
      games: 0,
      stats: {},
      spider: [],
      height: null,
      weight: null,
      headshot: null,
    });
  });

  test("team lines and FCS players are not FBS players; box-only players are kept", () => {
    const ids = model.players.map((p) => p.playerId);
    expect(ids).not.toContain("-7001");
    expect(ids).not.toContain("501");
    expect(player("107")).toMatchObject({
      name: "Box Only",
      position: null,
      group: "REC",
      groupInferred: true,
      jersey: null,
    });
    expect(player("102").stats.rushing?.yds).toBe(180);
  });

  test("a roster without a position falls back to an inferred peer group", () => {
    expect(player("108")).toMatchObject({
      position: null,
      positionName: null,
      group: "RB",
      groupInferred: true,
    });
  });
});

describe("percentiles", () => {
  test("mid-rank percentile among same-group peers with production", () => {
    expect(player("101").peers).toBe(13);
    // 200 yards per game: five peers below, one tied, thirteen in the group.
    expect(axis("101", "passYdsG")).toEqual({
      key: "passYdsG",
      value: 200,
      percentile: (6 / 13) * 100,
    });
  });

  test("lower-is-better statistics are inverted before storage", () => {
    // 2% interception rate: ten qualified peers threw none, one threw 10%.
    expect(axis("101", "intPct").value).toBeCloseTo(2);
    expect(axis("101", "intPct").percentile).toBeCloseTo(12.5);
    expect(axis("211", "intPct").percentile).toBeCloseTo(100 / 24);
  });

  test("an unqualified sample keeps its value but is not ranked or counted", () => {
    expect(axis("299", "cmpPct").value).toBeCloseTo(33.333, 2);
    expect(axis("299", "cmpPct").percentile).toBeNull();
    expect(axis("299", "passYdsG").percentile).toBeCloseTo((0.5 / 13) * 100);
    // An axis from a category the player never recorded stays unknown.
    expect(axis("299", "rushYdsG")).toEqual({
      key: "rushYdsG",
      value: null,
      percentile: null,
    });
  });

  test("groups below the peer minimum are not ranked", () => {
    expect(player("105").group).toBe("K");
    expect(player("105").spider.every((a) => a.percentile === null)).toBe(true);
    expect(axis("105", "fgm").value).toBe(2);
  });
});

describe("leaders", () => {
  test("national leaders rank FBS players and apply qualifying minimums", () => {
    const passing = model.leaders.find((c) => c.key === "passYds")!;
    expect(passing.rows[0]).toMatchObject({
      playerId: "101",
      name: "Ann Passer",
      team: "Alpha",
      value: 400,
      games: 2,
    });
    expect(passing.rows.map((r) => r.playerId)).not.toContain("501");
    const rating = model.leaders.find((c) => c.key === "rating")!;
    expect(rating.minimum).toMatch(/14 pass attempts/);
    expect(rating.rows.map((r) => r.playerId)).not.toContain("299");
    // Categories nobody recorded are omitted rather than shown empty.
    expect(model.leaders.find((c) => c.key === "puntAvg")).toBeUndefined();
  });

  test("team leaders list the top producers per phase and skip empty categories", () => {
    const leaders = Object.fromEntries(
      team("1").leaders.map((c) => [c.key, c.rows.map((r) => r.name)]),
    );
    expect(leaders.passYds).toEqual(["Ann Passer", "Peer 209", "Peer 205"]);
    expect(leaders.rushYds).toEqual(["Bob Runner", "Ira Inferred", "Ann Passer"]);
    expect(leaders.recYds).toEqual(["Cy Catcher", "Bob Runner", "Box Only"]);
    expect(leaders.tackles).toEqual(["Dee Fender"]);
    expect(leaders.defInt).toEqual(["Dee Fender"]);
    expect(team("5").leaders).toEqual([]);
  });
});

describe("poll", () => {
  test("normalizes the AP Top 25 from the ESPN rankings page", () => {
    expect(modelPoll(rankingsPage)).toEqual({
      name: "AP Top 25",
      label: "Final Rankings",
      final: true,
      ranks: [
        {
          rank: 1,
          teamId: "1",
          name: "Alpha",
          record: "5-0",
          points: 1500,
          firstPlaceVotes: 60,
          previousRank: 2,
        },
        {
          rank: 2,
          teamId: "2",
          name: "Beta",
          record: "1-2",
          points: null,
          firstPlaceVotes: 0,
          previousRank: null,
        },
      ],
    });
  });
  test("the playoff seedings come with the poll once the page carries all of them", () => {
    const seedings = (ranks: Record<string, unknown>[]) => ({
      ...rankingsPage,
      rankings: [
        ...rankingsPage.rankings,
        { id: 22, name: "College Football Playoff Seedings", ranks },
      ],
    });
    const logo = (id: number) => `https://a.espncdn.com/i/teamlogos/ncaa/500/${id}.png`;
    const page = seedings([
      { rank: 2, team_display_name: "Beta", team_logo: logo(2) },
      { rank: 1, team_display_name: "Alpha", team_logo: logo(1) },
      { rank: 3, team_display_name: "Unlisted" },
    ]);
    expect(modelPoll(page)!.seeds).toEqual([
      { seed: 1, teamId: "1", name: "Alpha" },
      { seed: 2, teamId: "2", name: "Beta" },
      { seed: 3, teamId: null, name: "Unlisted" },
    ]);
    // Before the field is chosen the poll is what it was, and so is its digest.
    expect("seeds" in modelPoll(rankingsPage)!).toBe(false);
    // Half a field is not a field.
    expect("seeds" in modelPoll(seedings([{ rank: 2, team_display_name: "Beta" }]))!).toBe(false);
    expect("seeds" in modelPoll(seedings([]))!).toBe(false);
  });
  test("a page without an AP poll yields no poll", () => {
    for (const page of [
      null,
      {},
      { rankings: [] },
      { rankings: [rankingsPage.rankings[0]] },
      "<!doctype html>",
    ])
      expect(modelPoll(page)).toBeNull();
    expect(modelSeason(cfbFixture()).overview.poll).toBeNull();
    expect(modelSeason(cfbFixture()).teams.every((t) => t.rank === null)).toBe(true);
  });
});

test("modeling is deterministic for identical input", () => {
  expect(JSON.stringify(modelSeason(cfbFixture()))).toBe(JSON.stringify(modelSeason(cfbFixture())));
});
