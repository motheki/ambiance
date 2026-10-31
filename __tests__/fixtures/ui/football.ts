// SYNTHETIC UI TEST DATA ONLY. No real players, provider records, or warehouse writes.
import type {
  FootballMetric,
  GameProfile,
  NflGame,
  NflPlayer,
  NflTeam,
  PlayerProfile,
  TeamProfile,
} from "../../../src/lib/nfl-types";

export const fixtureLabel = "SYNTHETIC UI FIXTURE — NOT REAL NFL DATA";
export const metric = (
  key: string,
  value: number | null,
  category = "passing",
): FootballMetric => ({
  category,
  key,
  label: key === "yards" ? "Passing yards" : "Touchdowns",
  value,
  displayValue: null,
});
export const home: NflTeam = {
  id: "991",
  name: "TEST Home Club",
  abbreviation: "TSTH",
  conference: "Test Conference",
  division: "Test Division",
  logo: null,
  color: "004c54",
  alternateColor: "ffffff",
};
export const away: NflTeam = {
  ...home,
  id: "992",
  name: "TEST Away Club",
  abbreviation: "TSTA",
  color: "e31837",
};
export const player: NflPlayer = {
  id: "99001",
  name: "TEST Quarterback",
  position: "QB",
  team: home.id,
  jersey: 0,
  height: null,
  weight: null,
  college: null,
  headshot: null,
  status: "Test only",
  season: 2026,
  games: 4,
  passingYards: 335,
  passingTds: 0,
  interceptions: null,
  rushingYards: -5,
  rushingTds: null,
  receivingYards: null,
  receivingTds: null,
  receptions: null,
  targets: null,
  fantasyPoints: null,
  rating: null,
};
export const games: NflGame[] = Array.from({ length: 7 }, (_, i) => ({
  id: String(99010 + i),
  season: 2026,
  week: i + 1,
  seasonType: i === 0 ? "PRE" : i === 6 ? "POST" : "REG",
  date: `2026-09-${String(10 + i).padStart(2, "0")}T17:00:00Z`,
  homeTeam: home.id,
  awayTeam: away.id,
  homeScore: [21, 0, null, 24, 30, 0, 17][i],
  awayScore: [0, 7, 14, 14, 3, 0, 10][i],
  completed: i !== 5,
}));
export const playerProfile: PlayerProfile = {
  player,
  seasons: [2026, 2025, 2024],
  seasonStats: [
    player,
    { ...player, season: 2024, passingYards: null },
    { ...player, season: 2025, passingYards: 0 },
  ],
  gameStats: games
    .map((g, i) => ({
      gameId: g.id,
      date: g.date,
      season: g.season,
      metrics: [
        metric("yards", [100, 0, null, 300, 40, -5, 90][i]),
        metric("tds", i === 2 ? null : 0),
      ],
    }))
    .reverse(),
  careerMetrics: [
    { ...metric("passingYards", 335, "passing"), label: "Passing yards" },
  ],
  careerCoverage: "partial",
  metrics: [metric("yards", 335)],
  games: [...games].reverse(),
  coverage: [],
  sources: [],
};
export const teamProfile: TeamProfile = {
  team: home,
  season: 2026,
  historyCoverage: "partial",
  players: [
    player,
    { ...player, id: "99008", name: "TEST Traded Player", team: away.id },
  ],
  games: [...games].reverse(),
  metrics: [metric("yards", 335)],
  seasonHistory: [
    { season: 2026, metrics: [metric("yards", 335)] },
    { season: 2024, metrics: [metric("yards", null)] },
    { season: 2025, metrics: [metric("yards", 0)] },
  ],
  coverage: [],
  sources: [],
};
export const gameProfile: GameProfile = {
  game: games[3],
  teams: [home, away],
  playerStats: [
    {
      player: {
        ...player,
        headshot:
          "https://static.www.nfl.com/image/upload/ambiance-test-only/headshot.png",
      },
      metrics: [metric("yards", 300), metric("tds", 0)],
    },
    {
      player: {
        ...player,
        id: "99002",
        name: "TEST Away Receiver",
        team: away.id,
        position: "WR",
      },
      metrics: [metric("receivingYards", 75, "receiving")],
    },
    {
      player: { ...player, id: "99003", name: "TEST Unknown Team", team: null },
      metrics: [metric("yards", 10)],
    },
    {
      player: { ...player, id: "99004", name: "TEST Defender", position: "CB" },
      metrics: [metric("soloTackles", 5, "defensive")],
    },
    {
      player: { ...player, id: "99005", name: "TEST Kicker", position: "K" },
      metrics: [metric("fieldGoalsMade", 2, "kicking")],
    },
    {
      player: {
        ...player,
        id: "99006",
        name: "TEST Unknown Position",
        position: "UNK",
      },
      metrics: [metric("yards", 1)],
    },
  ],
  teamStats: [
    { teamId: away.id, metrics: [metric("yards", 200), metric("tds", null)] },
    { teamId: home.id, metrics: [metric("yards", 300), metric("tds", 0)] },
  ],
  plays: [
    {
      id: "1",
      text: "TEST touchdown — synthetic scoring event",
      period: 1,
      clock: "10:00",
      scoringPlay: true,
    },
    {
      id: "2",
      text: "TEST non-scoring play",
      period: 2,
      clock: null,
      scoringPlay: false,
    },
  ],
  sources: [],
};
