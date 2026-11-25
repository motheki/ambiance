/** Synthetic college football season shared by the CFB test suites. Small
 * enough to verify by hand; shaped like the sportsdataverse loader rows. */
import { aggregatePlayerBox, type Columns, type SeasonInput } from "../../convex/cfb/model";

type Row = Record<string, unknown>;

const game = (
  id: string,
  date: string,
  home: [id: string, name: string, division: string, conference: string, points: number | null],
  away: [id: string, name: string, division: string, conference: string, points: number | null],
  extra: Row = {},
): Row => ({
  game_id: id,
  week: 1,
  season_type: "regular",
  start_date: date,
  completed: true,
  neutral_site: false,
  conference_game: false,
  home_id: home[0],
  home_team: home[1],
  home_division: home[2],
  home_conference: home[3],
  home_points: home[4],
  away_id: away[0],
  away_team: away[1],
  away_division: away[2],
  away_conference: away[3],
  away_points: away[4],
  notes: null,
  home_rank: null,
  away_rank: null,
  ...extra,
});
const side =
  (id: string, name: string, division: string, conference: string) => (points: number | null) =>
    [id, name, division, conference, points] as [string, string, string, string, number | null];
const alpha = side("1", "Alpha", "fbs", "Big Test");
const beta = side("2", "Beta", "fbs", "Big Test");
const gamma = side("3", "Gamma", "fbs", "Big Test");
const delta = side("4", "Delta", "fbs", "Other Conf");
const echo = side("5", "Echo", "fcs", "Small Conf");
const foxtrot = side("6", "Foxtrot", "fcs", "Small Conf");
const lower = side("900", "Division Two U", "ii", "Lower League");

export const schedule: Row[] = [
  game("1001", "2025-09-06T19:00:00.000Z", alpha(30), beta(10), {
    conference_game: true,
    home_rank: 5,
  }),
  // The same game again under a placeholder id and a date-only kickoff.
  game("77", "2025-09-06T04:00:00.000Z", alpha(30), beta(10), {
    conference_game: true,
  }),
  game("1002", "2025-09-13T19:00:00.000Z", beta(21), gamma(14), {
    conference_game: true,
  }),
  game("1003", "2025-09-20T19:00:00.000Z", gamma(17), alpha(24), {
    conference_game: true,
  }),
  // Flagged by the source, but the teams are in different conferences.
  game("1004", "2025-09-27T19:00:00.000Z", alpha(35), delta(7), {
    conference_game: true,
  }),
  game("1005", "2025-10-04T19:00:00.000Z", delta(20), echo(20)),
  game("1006", "2025-10-11T19:00:00.000Z", echo(28), lower(3)),
  game("1007", "2025-12-06T19:00:00.000Z", alpha(27), beta(20), {
    neutral_site: true,
    notes: "Big Test Championship",
  }),
  game("1008", "2026-01-01T19:00:00.000Z", alpha(31), delta(28), {
    season_type: "postseason",
    neutral_site: true,
    notes: "Test Bowl",
  }),
  game("1009", "2026-01-10T19:00:00.000Z", gamma(null), beta(null), {
    completed: false,
    conference_game: true,
  }),
  // Marked complete upstream without a score: the result is unknown.
  game("1010", "2025-10-18T19:00:00.000Z", foxtrot(null), echo(null), {
    conference_game: true,
  }),
];

export const teamInfo: Row[] = [
  {
    team_id: "1",
    school: "Alpha",
    mascot: "Aces",
    abbreviation: "ALP",
    conference: "Big Test",
    classification: "fbs",
    color: "#112233",
    alt_color: "#ffffff",
    venue_name: "Alpha Field",
    city: "Alphaville",
    state: "AL",
  },
  {
    team_id: "2",
    school: "Beta",
    mascot: "Bears",
    abbreviation: "BET",
    conference: "Big Test",
    classification: "fbs",
    color: "#223344",
    alt_color: null,
    venue_name: null,
    city: null,
    state: null,
  },
  {
    team_id: "3",
    school: "Gamma",
    mascot: "Geese",
    abbreviation: "GAM",
    conference: "Big Test",
    classification: "fbs",
    color: null,
    alt_color: null,
    venue_name: null,
    city: null,
    state: null,
  },
  {
    team_id: "4",
    school: "Delta",
    mascot: "Ducks",
    abbreviation: "DEL",
    conference: "Other Conf",
    classification: "fbs",
    color: null,
    alt_color: null,
    venue_name: null,
    city: null,
    state: null,
  },
  {
    team_id: "5",
    school: "Echo",
    mascot: "Eagles",
    abbreviation: "ECH",
    conference: "Small Conf",
    classification: "fcs",
    color: null,
    alt_color: null,
    venue_name: null,
    city: null,
    state: null,
  },
  // Foxtrot has no team-info row: identity falls back to the schedule.
  {
    team_id: "900",
    school: "Division Two U",
    mascot: null,
    abbreviation: null,
    conference: "Lower League",
    classification: "ii",
    color: null,
    alt_color: null,
    venue_name: null,
    city: null,
    state: null,
  },
];

export const espnTeams: Row[] = [
  {
    team_id: "1",
    abbreviation: "ALP",
    location: "Alpha",
    name: "Aces",
    color: "000000",
    alternate_color: "eeeeee",
    team_logo: "https://a.espncdn.com/i/teamlogos/ncaa/500/1.png",
  },
  // A logo outside the configured image paths is dropped rather than stored.
  {
    team_id: "2",
    abbreviation: "BET",
    location: "Beta",
    name: "Bears",
    color: "abcdef",
    alternate_color: "123456",
    team_logo: "https://a.espncdn.com/guid/abc/logos/default.png",
  },
  {
    team_id: "6",
    abbreviation: "FOX",
    location: "Foxtrot",
    name: "Foxes",
    color: "aa00aa",
    alternate_color: null,
    team_logo: "https://a.espncdn.com/i/teamlogos/ncaa/500/6.png",
  },
];

const roster = (
  team: string,
  id: string,
  name: string,
  position: string,
  extra: Row = {},
): Row => ({
  team_id: team,
  athlete_id: id,
  full_name: name,
  athlete_display_name: name,
  position_abbreviation: position,
  position_name: position === "-" ? "Unknown" : `${position} name`,
  jersey: "7",
  height: 74,
  weight: 210,
  experience_display_value: "Junior",
  birth_place_city: "Springfield",
  birth_place_state: "IL",
  headshot_href: `https://a.espncdn.com/i/headshots/college-football/players/full/${id}.png`,
  ...extra,
});

/** Eleven more quarterbacks, so the group clears the peer minimum. */
const peers = Array.from({ length: 11 }, (_, i) => {
  const k = i + 1;
  const team = String((i % 4) + 1);
  return {
    id: String(200 + k),
    team,
    game: { "1": "1001", "2": "1002", "3": "1003", "4": "1004" }[team]!,
    line: {
      "completions/passingAttempts": `${10 + k}/30`,
      passingYards: String(150 + 10 * k),
      passingTouchdowns: String(k % 4),
      interceptions: k === 11 ? "3" : "0",
    },
  };
});

export const rosters: Row[] = [
  roster("1", "101", "Ann Passer", "QB"),
  roster("1", "102", "Bob Runner", "RB"),
  roster("1", "103", "Cy Catcher", "WR"),
  roster("1", "104", "Dee Fender", "LB"),
  roster("1", "105", "Kit Kicker", "PK"),
  // Roster only: no box-score line anywhere.
  roster("1", "106", "Lyle Lineman", "OL", {
    height: 0,
    weight: 0,
    headshot_href: "https://example.com/x.png",
  }),
  // Position unknown, as in older seasons: the group is inferred.
  roster("1", "108", "Ira Inferred", "-"),
  roster("2", "299", "Sam Sparse", "QB"),
  ...peers.map((peer) => roster(peer.team, peer.id, `Peer ${peer.id}`, "QB")),
  // FCS rosters are not imported.
  roster("5", "501", "Fay Fcs", "QB"),
];

const line = (
  athlete: string,
  name: string,
  team: string,
  gameId: string,
  category: string,
  stats: Row,
): Row => ({
  athlete_id: athlete,
  athlete_name: name,
  team_id: team,
  game_id: gameId,
  category,
  ...stats,
});

export const playerBoxRows: Row[] = [
  line("101", "Ann Passer", "1", "1001", "passing", {
    "completions/passingAttempts": "20/30",
    passingYards: "250",
    passingTouchdowns: "3",
    interceptions: "1",
  }),
  line("101", "Ann Passer", "1", "1003", "passing", {
    "completions/passingAttempts": "10/20",
    passingYards: "150",
    passingTouchdowns: "1",
    interceptions: "0",
  }),
  line("101", "Ann Passer", "1", "1001", "rushing", {
    rushingAttempts: "5",
    rushingYards: "20",
    rushingTouchdowns: "0",
    longRushing: "12",
  }),
  line("101", "Ann Passer", "1", "1003", "rushing", {
    rushingAttempts: "3",
    rushingYards: "-5",
    rushingTouchdowns: "0",
    longRushing: "4",
  }),
  line("102", "Bob Runner", "1", "1001", "rushing", {
    rushingAttempts: "20",
    rushingYards: "100",
    rushingTouchdowns: "1",
    longRushing: "40",
  }),
  line("102", "Bob Runner", "1", "1003", "rushing", {
    rushingAttempts: "15",
    rushingYards: "80",
    rushingTouchdowns: "2",
    longRushing: "22",
  }),
  line("102", "Bob Runner", "1", "1001", "receiving", {
    receptions: "2",
    receivingYards: "15",
    receivingTouchdowns: "0",
    longReception: "9",
  }),
  line("103", "Cy Catcher", "1", "1001", "receiving", {
    receptions: "5",
    receivingYards: "80",
    receivingTouchdowns: "1",
    longReception: "33",
  }),
  line("103", "Cy Catcher", "1", "1003", "receiving", {
    receptions: "7",
    receivingYards: "120",
    receivingTouchdowns: "2",
    longReception: "--",
  }),
  line("104", "Dee Fender", "1", "1001", "defensive", {
    totalTackles: "8",
    soloTackles: "5",
    sacks: "1.5",
    tacklesForLoss: "2",
    passesDefended: "1",
    hurries: "0",
    defensiveTouchdowns: "0",
  }),
  line("104", "Dee Fender", "1", "1001", "interceptions", {
    interceptions: "1",
    interceptionYards: "20",
    interceptionTouchdowns: "0",
  }),
  line("105", "Kit Kicker", "1", "1001", "kicking", {
    "fieldGoalsMade/fieldGoalAttempts": "2/3",
    longFieldGoalMade: "45",
    "extraPointsMade/extraPointAttempts": "3/3",
    totalKickingPoints: "9",
  }),
  line("107", "Box Only", "1", "1003", "receiving", {
    receptions: "1",
    receivingYards: "9",
    receivingTouchdowns: "0",
    longReception: "9",
  }),
  line("108", "Ira Inferred", "1", "1001", "rushing", {
    rushingAttempts: "12",
    rushingYards: "60",
    rushingTouchdowns: "0",
    longRushing: "15",
  }),
  line("299", "Sam Sparse", "2", "1002", "passing", {
    "completions/passingAttempts": "1/3",
    passingYards: "30",
    passingTouchdowns: "0",
    interceptions: "0",
  }),
  ...peers.map((peer) =>
    line(peer.id, `Peer ${peer.id}`, peer.team, peer.game, "passing", peer.line),
  ),
  // ESPN's team line and an FCS player: neither is an FBS player.
  line("-7001", " Team", "1", "1001", "rushing", {
    rushingAttempts: "1",
    rushingYards: "-15",
    rushingTouchdowns: "0",
    longRushing: "0",
  }),
  line("501", "Fay Fcs", "5", "1005", "passing", {
    "completions/passingAttempts": "9/9",
    passingYards: "500",
    passingTouchdowns: "9",
    interceptions: "0",
  }),
];

export function toColumns(rows: Row[]): Columns {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return Object.fromEntries(keys.map((key) => [key, rows.map((row) => row[key] ?? null)]));
}

export const teamBox: Row[] = [
  {
    game_id: "1001",
    team_id: "1",
    totalYards: "450",
    netPassingYards: "250",
    rushingYards: "200",
    firstDowns: "25",
    turnovers: "1",
    totalPenaltiesYards: "5-45",
    thirdDownEff: "6-12",
  },
  {
    game_id: "1001",
    team_id: "2",
    totalYards: "300",
    netPassingYards: "180",
    rushingYards: "120",
    firstDowns: "15",
    turnovers: "2",
    totalPenaltiesYards: "0-0",
    thirdDownEff: "3-13",
  },
];

/** `content.data` of the ESPN rankings page. */
export const rankingsPage = {
  rankings: [
    {
      id: 21,
      name: "College Football Playoff Rankings",
      ranks: [{ rank: 1, team_display_name: "Gamma" }],
    },
    {
      id: 1,
      name: "AP Top 25",
      ranks: [
        {
          rank: 2,
          team_display_name: "Beta",
          formatted_record: "1-2",
          first_place_votes: 0,
          previous_rank: 0,
          points: 0,
          team_url: "https://www.espn.com/college-football/team/_/id/2/beta-bears",
        },
        {
          rank: 1,
          team_display_name: "Alpha",
          formatted_record: "5-0",
          first_place_votes: 60,
          previous_rank: 2,
          points: 1500,
          team_logo: "https://a.espncdn.com/i/teamlogos/ncaa/500/1.png",
        },
      ],
    },
  ],
  weekFilters: [
    { label: "Week 2", selected: false },
    { label: "Final Rankings", selected: true },
  ],
};

export function cfbFixture(overrides: Partial<SeasonInput> = {}): SeasonInput {
  return {
    season: 2025,
    schedule,
    teamInfo,
    espnTeams,
    rosters,
    playerBox: aggregatePlayerBox(toColumns(playerBoxRows)),
    teamBox,
    poll: null,
    ...overrides,
  };
}
