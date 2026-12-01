/** Minimal NFLverse season shared by the derived-view suites (search, leaders,
 * peers). Two weeks of KC at BUF; quarterbacks with passing lines. */
import type { SeasonInput } from "../../convex/nflverse/model";

export const RETRIEVED_AT = "2026-11-01T00:00:00Z";
type Player = {
  id: string;
  name: string;
  position?: string;
  yards?: number;
  attempts?: number;
};
export const DEFAULT_PLAYERS: Player[] = [
  { id: "00-0000001", name: "Test Quarterback", yards: 300, attempts: 30 },
  { id: "00-0000002", name: "Other Quarterback", yards: 200, attempts: 25 },
  { id: "00-0000003", name: "Unobserved Player" },
];

export function nflSeason(year = 2024, players: Player[] = DEFAULT_PLAYERS): SeasonInput {
  const roster = players.map((p) => ({
    gsis_id: p.id,
    season: String(year),
    team: "KC",
    position: p.position ?? "QB",
    full_name: p.name,
  }));
  const schedules = [1, 2].map((week) => ({
    game_id: `${year}_0${week}_KC_BUF`,
    season: String(year),
    week: String(week),
    game_type: "REG",
    away_team: "KC",
    home_team: "BUF",
    gameday: `${year}-09-${week === 1 ? "08" : "15"}`,
    away_score: "17",
    home_score: "20",
    espn: String(400000000 + year * 100 + week),
  }));
  return {
    season: year,
    retrievedAt: RETRIEVED_AT,
    teams: [
      { team_abbr: "KC", team_name: "Kansas City Chiefs" },
      { team_abbr: "BUF", team_name: "Buffalo Bills" },
    ],
    players: roster,
    rosters: roster,
    schedules,
    playerStats: players
      .filter((p) => p.yards !== undefined)
      .flatMap((p) =>
        schedules.map((g) => ({
          player_id: p.id,
          season: String(year),
          season_type: "REG",
          week: g.week,
          game_id: g.game_id,
          team: "KC",
          position: p.position ?? "QB",
          passing_yards: String(p.yards),
          completions: String(Math.round((p.attempts ?? 20) * 0.6)),
          attempts: String(p.attempts ?? 20),
          passing_interceptions: "0",
        })),
      ),
    teamStats: [],
    sources: [
      {
        name: "nflverse",
        url: `https://example.org/${year}.parquet`,
        retrievedAt: RETRIEVED_AT,
        rows: 4,
        license: "CC-BY-4.0",
      },
    ],
  };
}
