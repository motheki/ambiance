// SYNTHETIC DATA ONLY. Every team, game and label here is made up.
import { describe, expect, test } from "bun:test";
import {
  bracketWinner,
  buildBracket,
  type BracketGame,
  type BracketNode,
} from "../../src/lib/football/bracket";
import { nflBracket, nflPlayoffRounds } from "../../src/components/nfl/playoffs";
import { weekName } from "../../src/components/nfl/weeks";
import {
  bowlName,
  cfbBracket,
  cfbRounds,
  cfpRound,
  fcsRound,
} from "../../src/components/college/playoffs";
import {
  cfbBracketWeeks,
  cfbGamesPlan,
  isUpcomingGame,
} from "../../src/components/college/schedule";
import type { CfbGame, CfbWeek } from "../../src/lib/cfb-types";
import type { NflGame, NflTeam } from "../../src/lib/nfl-types";

const ROUNDS = [
  { key: "one", label: "Round one" },
  { key: "two", label: "Round two" },
  { key: "three", label: "Round three" },
];
/** A bracket game the first team wins unless a score says otherwise. */
function tie(
  id: string,
  round: number,
  a: string,
  b: string,
  extra: Partial<BracketGame> & { seeds?: [number, number]; scores?: [number, number] | null } = {},
): BracketGame {
  const { seeds, scores = [21, 7], ...rest } = extra;
  const side = (team: string, index: 0 | 1) => ({
    id: team,
    name: `Team ${team}`,
    short: team.toUpperCase(),
    logo: null,
    seed: seeds?.[index] ?? null,
    score: scores?.[index] ?? null,
  });
  return {
    id,
    round,
    date: `2027-01-${String(round * 7 + Number(id.replace(/\D/g, "") || 1)).padStart(2, "0")}`,
    completed: scores !== null,
    href: `/games/${id}`,
    label: null,
    group: null,
    sides: [side(a, 0), side(b, 1)],
    ...rest,
  };
}
const ids = (nodes: BracketNode[]) => nodes.map((node) => node.game.id);

describe("a bracket from published games", () => {
  test("each game sits on the games its teams came from; a bye has none", () => {
    const bracket = buildBracket({
      rounds: ROUNDS,
      games: [
        tie("g5", 2, "a", "c"),
        tie("g4", 1, "c", "f"),
        tie("g3", 1, "a", "e"),
        tie("g2", 0, "c", "d"),
        tie("g1", 0, "a", "b"),
      ],
    })!;
    expect(bracket.rounds.map((round) => round.key)).toEqual(["one", "two", "three"]);
    expect(bracket.roots.length).toBe(1);
    const [{ node, trail }] = bracket.roots;
    expect(trail).toBe(0);
    expect(node.game.id).toBe("g5");
    expect(ids(node.feeders)).toEqual(["g3", "g4"]);
    // Teams e and f did not play in round one: one feeder each, not two.
    expect(ids(node.feeders[0].feeders)).toEqual(["g1"]);
    expect(ids(node.feeders[1].feeders)).toEqual(["g2"]);
    expect(bracket.open).toEqual([]);
    expect(bracket.champion?.id).toBe("a");
  });

  test("a finished bracket shows only the rounds that were played", () => {
    const bracket = buildBracket({
      rounds: ROUNDS,
      games: [tie("g1", 1, "a", "b"), tie("g2", 1, "c", "d"), tie("g3", 2, "a", "c")],
    })!;
    expect(bracket.rounds.map((round) => round.key)).toEqual(["two", "three"]);
  });

  test("a bracket being played keeps its later rounds as open slots", () => {
    const bracket = buildBracket({
      rounds: ROUNDS,
      games: [
        tie("g1", 0, "a", "b"),
        tie("g2", 0, "c", "d", { scores: null }),
        tie("g3", 0, "e", "f", { scores: null }),
        tie("g4", 0, "g", "h", { scores: null }),
      ],
      expected: [4, 2, 1],
    })!;
    expect(bracket.rounds.length).toBe(3);
    expect(bracket.roots.map((root) => root.trail)).toEqual([0, 0, 0, 0]);
    expect(bracket.open).toEqual([
      { round: ROUNDS[1], slots: 2 },
      { round: ROUNDS[2], slots: 1 },
    ]);
    expect(bracket.champion).toBeNull();
  });

  test("a game no later game was played from keeps its own column", () => {
    const bracket = buildBracket({
      rounds: ROUNDS,
      games: [tie("g1", 0, "a", "b"), tie("g2", 0, "c", "d"), tie("g3", 1, "a", "e")],
      expected: [2, 2, 1],
    })!;
    expect(
      bracket.roots
        .map((root) => [root.node.game.id, root.trail])
        .sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    ).toEqual([
      ["g2", 1],
      ["g3", 0],
    ]);
  });

  test("seeded games of one round are ordered so the next round's pairs are neighbours", () => {
    const bracket = buildBracket({
      rounds: ROUNDS,
      games: [
        tie("g1", 0, "a", "h", { seeds: [1, 8] }),
        tie("g2", 0, "b", "g", { seeds: [2, 7] }),
        tie("g3", 0, "c", "f", { seeds: [3, 6] }),
        tie("g4", 0, "d", "e", { seeds: [4, 5] }),
      ],
      expected: [4, 2, 1],
    })!;
    expect(bracket.roots.map((root) => root.node.game.sides[0].seed)).toEqual([1, 4, 2, 3]);
  });

  test("regions stay together and in one order", () => {
    const bracket = buildBracket({
      rounds: ROUNDS,
      games: [
        tie("g1", 0, "a", "b", { group: "West" }),
        tie("g2", 0, "c", "d", { group: "East" }),
        tie("g3", 0, "e", "f", { group: "West" }),
        tie("g4", 0, "g", "h", { group: "East" }),
      ],
      expected: [4, 2, 1],
    })!;
    expect(bracket.roots.map((root) => root.node.game.group)).toEqual([
      "East",
      "East",
      "West",
      "West",
    ]);
  });

  test("no games is no bracket, and a game outside the rounds is ignored", () => {
    expect(buildBracket({ rounds: ROUNDS, games: [] })).toBeNull();
    expect(buildBracket({ rounds: ROUNDS, games: [tie("g1", 7, "a", "b")] })).toBeNull();
  });

  test("only a completed, scored, untied game has a winner", () => {
    expect(bracketWinner(tie("g1", 0, "a", "b"))).toBe(0);
    expect(bracketWinner(tie("g1", 0, "a", "b", { scores: [3, 10] }))).toBe(1);
    expect(bracketWinner(tie("g1", 0, "a", "b", { scores: [7, 7] }))).toBeNull();
    expect(bracketWinner(tie("g1", 0, "a", "b", { scores: null }))).toBeNull();
    expect(bracketWinner(tie("g1", 0, "a", "b", { completed: false }))).toBeNull();
  });
});

describe("NFL playoffs", () => {
  const club = (id: string, conference: string): NflTeam => ({
    id,
    name: `TEST Club ${id}`,
    abbreviation: `T${id}`,
    conference,
    division: `${conference} One`,
    logo: null,
  });
  const clubs = [
    ...["1", "2", "3", "4"].map((id) => club(id, "Test A")),
    ...["5", "6", "7", "8"].map((id) => club(id, "Test B")),
  ];
  let serial = 0;
  const game = (
    week: number,
    away: string,
    home: string,
    extra: Partial<NflGame> = {},
  ): NflGame => ({
    id: `synthetic-${++serial}`,
    season: 2026,
    week,
    seasonType: "POST",
    date: `2027-01-${String(week - 9).padStart(2, "0")}T18:00:00Z`,
    awayTeam: away,
    homeTeam: home,
    awayScore: 10,
    homeScore: 24,
    completed: true,
    ...extra,
  });
  const regular = game(18, "1", "2", { seasonType: "REG" });
  const wildCard = [game(19, "3", "2"), game(19, "7", "6")];
  const season = [
    regular,
    ...wildCard,
    game(20, "2", "1"),
    game(20, "6", "5"),
    game(21, "4", "1"),
    game(21, "8", "5"),
  ];

  test("playoff weeks are named for their rounds, counted on from the regular season", () => {
    const rounds = nflPlayoffRounds(season)!;
    expect([...rounds].map(([week, round]) => [week, round.short])).toEqual([
      [19, "WC"],
      [20, "DIV"],
      [21, "CONF"],
    ]);
    expect(weekName("POST", 19, rounds)).toBe("Wild Card");
    expect(weekName("POST", 19)).toBe("Playoffs 19");
    expect(weekName("REG", 18, rounds)).toBe("Week 18");
  });

  test("a season without playoff games has no rounds, and an older format none of these", () => {
    expect(nflPlayoffRounds([regular])?.size).toBe(0);
    expect(nflPlayoffRounds(season.map((entry) => ({ ...entry, season: 1982 })))).toBeNull();
    expect(nflPlayoffRounds([...season, game(25, "1", "5")])).toBeNull();
    expect(nflBracket([regular], clubs)).toBeNull();
  });

  test("the bracket keeps conferences apart until the last game", () => {
    const bracket = nflBracket([...season, game(22, "1", "5", { awayScore: 31 })], clubs)!;
    expect(bracket.rounds.map((round) => round.label)).toEqual([
      "Wild Card",
      "Divisional",
      "Conference Championships",
      "Super Bowl",
    ]);
    expect(bracket.champion?.name).toBe("TEST Club 1");
    const [{ node: final }] = bracket.roots;
    expect(final.game.label).toBeNull();
    expect(final.game.sides.map((side) => side.short)).toEqual(["T1", "T5"]);
    expect(final.feeders.map((node) => node.game.label)).toEqual(["Test A", "Test B"]);
    // Club 4 reached the conference game without an earlier one; club 1 won two.
    const [divisional] = final.feeders[0].feeders;
    expect(final.feeders[0].feeders.length).toBe(1);
    expect(divisional.game.sides.map((side) => side.short)).toEqual(["T2", "T1"]);
    expect(divisional.feeders[0].game.sides.map((side) => side.short)).toEqual(["T3", "T2"]);
  });

  test("the season being played shows the rounds still to be set", () => {
    const live = nflBracket([regular, ...wildCard], clubs, true)!;
    expect(live.open.map(({ round, slots }) => [round.label, slots])).toEqual([
      ["Divisional", 4],
      ["Conference Championships", 2],
      ["Super Bowl", 1],
    ]);
    expect(nflBracket([regular, ...wildCard], clubs)!.open).toEqual([]);
  });

  test("two games in the last round are not one bracket", () => {
    expect(nflBracket([...season, game(22, "1", "5"), game(22, "2", "6")], clubs)).toBeNull();
  });
});

describe("college playoffs", () => {
  let serial = 0;
  const side = (
    teamId: string,
    points: number | null,
    extra: Partial<CfbGame["home"]> = {},
  ): CfbGame["home"] => ({
    teamId,
    name: `Synthetic ${teamId}`,
    abbreviation: `S${teamId}`,
    logo: null,
    color: null,
    subdivision: "fbs",
    conference: "Test Conference",
    rank: null,
    points,
    linked: true,
    ...extra,
  });
  const game = (
    notes: string | null,
    away: CfbGame["away"],
    home: CfbGame["home"],
    extra: Partial<CfbGame> = {},
  ): CfbGame => ({
    gameId: `synthetic-${++serial}`,
    week: 1,
    seasonType: "postseason",
    date: `2026-12-${String(10 + serial).padStart(2, "0")}T20:00:00Z`,
    completed: home.points !== null,
    neutral: true,
    conferenceGame: false,
    venue: null,
    notes,
    home,
    away,
    boxScore: false,
    ...extra,
  });
  const seeded = (seed: number, points: number | null) =>
    side(String(seed), points, { rank: seed });

  test("a playoff game is known by its label; other bowls are not playoff games", () => {
    expect(cfpRound("College Football Playoff First Round Game")).toBe("first");
    expect(
      cfpRound("College Football Playoff Quarterfinal at the Example Bowl Presented by Sponsor"),
    ).toBe("quarterfinal");
    expect(cfpRound("CFP Semifinal at the Example Bowl")).toBe("semifinal");
    expect(cfpRound("EXAMPLE BOWL GAME PRES. BY SPONSOR - SEMIFINAL")).toBe("semifinal");
    expect(cfpRound("College Football Playoff National Championship Presented by Sponsor")).toBe(
      "final",
    );
    expect(cfpRound("Example Bowl")).toBeNull();
    expect(cfpRound(null)).toBeNull();
    expect(fcsRound("FCS Championship - First Round")).toBe("first");
    expect(fcsRound("FCS Championship - Second Round")).toBe("second");
    expect(fcsRound("FCS Championship - Quarterfinals")).toBe("quarterfinal");
    expect(fcsRound("FCS Championship - Semifinals")).toBe("semifinal");
    expect(fcsRound("FCS Championship")).toBe("final");
    expect(fcsRound("Example Bowl")).toBeNull();
  });

  test("a card is captioned with the bowl, without its sponsor", () => {
    expect(
      bowlName("College Football Playoff Quarterfinal at the Example Bowl Presented by Sponsor"),
    ).toBe("Example Bowl");
    expect(bowlName("EXAMPLE BOWL GAME PRES. BY SPONSOR - SEMIFINAL")).toBe("EXAMPLE BOWL");
    expect(bowlName("College Football Playoff First Round Game")).toBeNull();
    expect(bowlName(null)).toBeNull();
  });

  test("the twelve-team playoff: byes, seeds and the champion", () => {
    const first = "College Football Playoff First Round Game";
    const quarter =
      "College Football Playoff Quarterfinal at the Example Bowl Presented by Sponsor";
    const games = [
      game("Example Bowl", side("90", 3), side("91", 10)),
      ...[
        [12, 5],
        [11, 6],
        [10, 7],
        [9, 8],
      ].map(([away, home]) => game(first, seeded(away, 7), seeded(home, 28))),
      ...[
        [8, 1],
        [7, 2],
        [6, 3],
        [5, 4],
      ].map(([away, home]) => game(quarter, seeded(away, 14), seeded(home, 21))),
      game("CFP Semifinal at the Example Bowl", seeded(4, 17), seeded(1, 20)),
      game("CFP Semifinal at the Other Bowl", seeded(3, 17), seeded(2, 20)),
      game(
        "College Football Playoff National Championship Presented by Sponsor",
        seeded(2, 24),
        seeded(1, 27),
      ),
    ];
    const bracket = cfbBracket(games, "fbs", 2026)!;
    expect(bracket.rounds.map((round) => round.label)).toEqual([
      "First round",
      "Quarterfinals",
      "Semifinals",
      "Championship",
    ]);
    expect(bracket.champion?.name).toBe("Synthetic 1");
    const [{ node: final }] = bracket.roots;
    expect(final.feeders.length).toBe(2);
    const quarterfinal = final.feeders
      .flatMap((semifinal) => semifinal.feeders)
      .find((node) => node.game.sides.some((entry) => entry.seed === 1))!;
    expect(quarterfinal.game.label).toBe("Example Bowl");
    // The top seed had a bye: only its opponent came from a first-round game.
    expect(quarterfinal.feeders.length).toBe(1);
    expect(quarterfinal.feeders[0].game.sides.map((entry) => entry.seed)).toEqual([9, 8]);
    // Rounds index the list the bracket was built with.
    expect(cfbRounds("fbs")[quarterfinal.game.round].key).toBe("quarterfinal");
  });

  test("when only the title game is labelled, each finalist's bowl before it is its semifinal", () => {
    const games = [
      game("Example Bowl", seeded(4, 17), seeded(1, 37), { date: "2026-12-31T20:00:00Z" }),
      game("Other Bowl", seeded(3, 0), seeded(2, 38), { date: "2026-12-31T23:00:00Z" }),
      game("Third Bowl", side("90", 3), side("91", 10), { date: "2026-12-30T20:00:00Z" }),
      game(
        "College Football Playoff National Championship Presented by Sponsor",
        seeded(2, 45),
        seeded(1, 40),
        { date: "2027-01-11T20:00:00Z" },
      ),
    ];
    const bracket = cfbBracket(games, "fbs", 2026)!;
    expect(bracket.rounds.map((round) => round.label)).toEqual(["Semifinals", "Championship"]);
    expect(bracket.roots[0].node.feeders.length).toBe(2);
    expect(bracket.champion?.name).toBe("Synthetic 2");
  });

  test("there is no playoff bracket before the playoff, or from half of a past one", () => {
    const final = game(
      "College Football Playoff National Championship Presented by Sponsor",
      seeded(2, 24),
      seeded(1, 27),
    );
    expect(cfbBracket([final], "fbs", 2013)).toBeNull();
    const semifinal = game("CFP Semifinal at the Example Bowl", seeded(4, 17), seeded(1, 20));
    expect(cfbBracket([semifinal], "fbs", 2025)).toBeNull();
    expect(cfbBracket([semifinal], "fbs", 2025, true)?.open.map((entry) => entry.slots)).toEqual([
      1,
    ]);
  });

  test("the FCS Championship being played: its own teams only, later rounds open", () => {
    const fcs = (id: string, points: number | null) => side(id, points, { subdivision: "fcs" });
    const games = [
      game("FCS Championship - First Round", fcs("1", 10), fcs("2", 20), {
        seasonType: "regular",
      }),
      game("FCS Championship - First Round", fcs("3", null), fcs("4", null), {
        seasonType: "regular",
      }),
      // An FBS opponent or a missing label keeps a game out of the bracket.
      game("FCS Championship - First Round", fcs("5", 3), side("6", 30)),
      game(null, fcs("7", 3), fcs("8", 30)),
    ];
    const bracket = cfbBracket(games, "fcs", 2026, true)!;
    expect(bracket.roots.length).toBe(2);
    expect(bracket.roots[0].node.game.sides[0].seed).toBeNull();
    expect(bracket.open.map(({ round, slots }) => [round.label, slots])).toEqual([
      ["Second round", 8],
      ["Quarterfinals", 4],
      ["Semifinals", 2],
      ["Championship", 1],
    ]);
    expect(cfbBracket(games, "fcs", 2026)).toBeNull();
  });

  const week = (
    seasonType: CfbWeek["seasonType"],
    number: number,
    games: number,
    completed: number,
    start: string,
    end: string,
  ): CfbWeek => ({ seasonType, week: number, games, completed, start, end });
  const weeks = [
    week("regular", 11, 4, 0, "2026-11-10T17:00:00Z", "2026-11-14T17:00:00Z"),
    week("regular", 12, 4, 4, "2026-11-17T17:00:00Z", "2026-11-21T17:00:00Z"),
    week("regular", 13, 4, 2, "2026-11-24T17:00:00Z", "2026-11-28T23:00:00Z"),
    week("regular", 14, 2, 0, "2026-12-05T17:00:00Z", "2026-12-05T23:00:00Z"),
    week("postseason", 1, 6, 0, "2026-12-19T17:00:00Z", "2027-01-18T23:00:00Z"),
  ];
  const names = (list: readonly CfbWeek[]) =>
    list.map((entry) => `${entry.seasonType} ${entry.week}`);

  test("a week being played is offered under both results and upcoming", () => {
    const plan = cfbGamesPlan(weeks, "2026-11-28");
    expect(names(plan.resultWeeks)).toEqual(["regular 11", "regular 12", "regular 13"]);
    expect(names(plan.upcomingWeeks)).toEqual(["regular 13", "regular 14", "postseason 1"]);
    expect(names([plan.results!, plan.upcoming!])).toEqual(["regular 13", "regular 13"]);
    // A past week with no result is still a results week, never the default.
    expect(names([cfbGamesPlan(weeks.slice(0, 1), "2026-11-28").results!])).toEqual(["regular 11"]);
  });

  test("the address picks each section's week; a future ?week= is the upcoming one", () => {
    const future = { seasonType: "regular" as const, week: 14 };
    const linked = cfbGamesPlan(weeks, "2026-11-28", { week: future });
    expect(names([linked.results!, linked.upcoming!])).toEqual(["regular 13", "regular 14"]);
    const both = cfbGamesPlan(weeks, "2026-11-28", {
      week: { seasonType: "regular", week: 12 },
      upcoming: { seasonType: "postseason", week: 1 },
    });
    expect(names([both.results!, both.upcoming!])).toEqual(["regular 12", "postseason 1"]);
    const done = cfbGamesPlan(weeks.slice(0, 2), "2027-02-01");
    expect(done.upcoming).toBeNull();
    expect(done.upcomingWeeks).toEqual([]);
  });

  test("a game is upcoming until it is played, scored or past", () => {
    const fixture = {
      completed: false,
      date: "2026-12-05T17:00:00Z",
      home: { points: null },
      away: { points: null },
    };
    expect(isUpcomingGame(fixture, "2026-12-05")).toBe(true);
    expect(isUpcomingGame(fixture, "2026-12-06")).toBe(false);
    expect(isUpcomingGame({ ...fixture, date: null }, "2026-12-06")).toBe(true);
    expect(isUpcomingGame({ ...fixture, completed: true }, "2026-12-01")).toBe(false);
    expect(isUpcomingGame({ ...fixture, home: { points: 0 } }, "2026-12-01")).toBe(false);
  });

  test("the weeks read for a bracket are the ones that can hold its games", () => {
    expect(names(cfbBracketWeeks(weeks, "fbs", 2026))).toEqual(["postseason 1"]);
    expect(cfbBracketWeeks(weeks, "fbs", 2013)).toEqual([]);
    expect(names(cfbBracketWeeks(weeks, "fcs", 2026))).toEqual([
      "regular 13",
      "regular 14",
      "postseason 1",
    ]);
  });
});
