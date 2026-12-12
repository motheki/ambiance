import { describe, expect, test } from "vite-plus/test";
import { parquetWriteBuffer } from "hyparquet-writer";
import { buildSeason, type SeasonInput, type SourceRow } from "../../../convex/nflverse/model";
import { weeklyMetrics } from "../../../convex/nflverse/model_metrics";
import { decodeAsset, seasonAssets } from "../../../convex/nflverse/source";
import { documents } from "../../../convex/nflverse/documents";
import { MAX_PLAYERS, rowKey } from "../../../convex/native";
import { isFootballId } from "../../../src/lib/football/ids";

function input(season: number, extra: Partial<SeasonInput> = {}): SeasonInput {
  return {
    season,
    retrievedAt: "2026-11-13T00:00:00Z",
    sources: [],
    teams: [],
    players: [],
    rosters: [],
    schedules: [],
    playerStats: [],
    teamStats: [],
    ...extra,
  };
}
function schedule(game_id: string): SourceRow {
  const [season, week, away_team, home_team] = game_id.split("_");
  return {
    season,
    week: String(+week),
    game_id,
    game_type: "REG",
    away_team,
    home_team,
    gameday: `${season}-11-07`,
    home_score: "0",
    away_score: "0",
  };
}
// Selected source columns from the public 1999 WEEK release, fetched 2026-11-13.
// Player ordinal 7442 and team ordinal 254 are independent observations of this game.
const bono: SourceRow = {
  season: "1999",
  season_type: "REG",
  week: "9",
  game_id: "1999_09_PHI_CAR",
  player_id: "00-0001471",
  player_name: "S.Bono",
  player_display_name: "Steve Bono",
  position: "QB",
  team: "",
  opponent_team: "",
  completions: "0",
  attempts: "1",
  passing_yards: "0",
  passing_tds: "0",
  passing_interceptions: "0",
  sacks_suffered: "0",
  sack_yards_lost: "0",
  carries: "2",
  rushing_yards: "-2",
  rushing_tds: "0",
  receptions: "0",
  targets: "0",
  receiving_yards: "0",
  receiving_tds: "0",
  fumbles_total: "0",
  fumbles_lost_total: "0",
  def_tackles_solo: "0",
  def_tackles_for_loss: "0",
  def_sacks: "0",
  def_qb_hits: "0",
  def_interceptions: "0",
  def_interception_yards: "0",
  def_pass_defended: "0",
  def_tds: "0",
  fg_made: "0",
  fg_att: "0",
  pat_made: "0",
  pat_att: "0",
  pt_att: "0",
  pt_yards: "0",
  pt_inside_20: "0",
  kickoff_returns: "0",
  kickoff_return_yards: "0",
  punt_returns: "0",
  punt_return_yards: "0",
  fantasy_points: "-0.2",
};

describe("season player array boundary", () => {
  function roster(count: number): SourceRow[] {
    return Array.from({ length: count }, (_, i) => ({
      season: "1987",
      team: "MIN",
      full_name: "Same Name",
      source_record_id: `roster-${i.toString(16).padStart(20, "0")}`,
    }));
  }

  test.each([4001, 8192])("retains all %i roster observations without name merging", (count) => {
    expect(MAX_PLAYERS).toBe(8192);
    const rosters = roster(count);
    const result = buildSeason(input(1987, { rosters }));
    expect(result.players).toHaveLength(count);
    expect(result.details).toHaveLength(count);
    expect(result.teams[0].players).toHaveLength(count);
    expect(result.players.map((p) => p.id)).toEqual(rosters.map((r) => r.source_record_id));
    expect(result.players.every((p) => p.name === "Same Name" && p.games === null)).toBe(true);
    expect(rosters).toHaveLength(count);
  });

  test("1987-sized roster and last-season directory identities remain separate", () => {
    const rosters = roster(2901);
    const players = Array.from({ length: 1525 }, (_, i) => ({
      gsis_id: `00-${i.toString().padStart(7, "0")}`,
      full_name: "Same Name",
      last_season: "1987",
      latest_team: "MIN",
    }));
    const result = buildSeason(input(1987, { rosters, players }));
    expect(result.players).toHaveLength(4426);
    expect(new Set(result.players.map((p) => p.id))).toEqual(
      new Set([...rosters.map((r) => r.source_record_id), ...players.map((r) => r.gsis_id)]),
    );
  });

  test("rejects 8193 players instead of truncating the Convex array", () => {
    const rosters = roster(8193);
    expect(() => buildSeason(input(1987, { rosters }))).toThrow("Season exceeds 8192 players");
    expect(rosters).toHaveLength(8193);
  });
});

describe("lossless historical observations", () => {
  test("1999 Bono and blank-team team totals never acquire CAR by game-side or roster inference", () => {
    const teamRow = Object.fromEntries(
      Object.entries(bono).filter(
        ([k]) =>
          ![
            "player_id",
            "player_name",
            "player_display_name",
            "position",
            "fantasy_points",
          ].includes(k),
      ),
    );
    const source = input(1999, {
      schedules: [schedule(bono.game_id)],
      playerStats: [bono],
      teamStats: [teamRow],
      rosters: [
        {
          season: "1999",
          gsis_id: bono.player_id,
          full_name: "Steve Bono",
          team: "CAR",
        },
      ],
    });
    const before = JSON.stringify(source);
    const result = buildSeason(source);
    expect(JSON.stringify(source)).toBe(before);
    expect(result.unattributed).toHaveLength(2);
    expect(result.unattributed[0]).toMatchObject({
      gameId: bono.game_id,
      playerId: bono.player_id,
      teamId: null,
      sourceDataset: "playerStats",
      sourceRowOrdinal: 0,
      reasons: ["missing-team"],
      sourceIdentity: {
        team: "",
        opponent_team: "",
        player_display_name: "Steve Bono",
      },
      metrics: weeklyMetrics(bono),
    });
    expect(result.unattributed[1]).toMatchObject({
      teamId: null,
      playerId: null,
      sourceDataset: "teamStats",
      sourceRowOrdinal: 0,
      reasons: ["missing-team"],
      metrics: weeklyMetrics(teamRow, true),
    });
    expect(result.games[0].playerStats).toEqual([]);
    expect(result.games[0].teamStats).toEqual([]);
    expect(result.players[0].games).toBeNull();
    expect(result.players[0].rushingYards).toBeNull();
    expect(result.aggregates).toEqual([]);
    expect(result.statistics).toEqual({});
    expect(result.season).toMatchObject({
      unattributedPlayerStats: 1,
      unattributedTeamStats: 1,
    });
    expect([...documents(result)].filter((r) => r.kind === "unattributed").map(rowKey)).toEqual([
      "0",
      "teamStats/0",
    ]);
  });

  test("2010 Team rows and zero/null placeholders stay private and distinct by source ordinal", () => {
    const row = {
      season: "2010",
      season_type: "REG",
      week: "16",
      game_id: "2010_16_CAR_PIT",
      team: "CAR",
      opponent_team: "PIT",
      player_id: "",
      player_name: "Team",
      def_tackles_solo: "3",
      def_sacks: "0",
      def_tds: "",
    };
    const result = buildSeason(
      input(2010, {
        schedules: [schedule(row.game_id)],
        playerStats: [
          row,
          row,
          { ...row, player_name: "", player_id: "0" },
          { ...row, player_name: "", def_tackles_solo: "0" },
          { ...row, player_id: "00-0000001" },
        ],
      }),
    );
    expect(result.unattributed.map((r) => r.sourceRowOrdinal)).toEqual([0, 1, 2, 3, 4]);
    expect(result.unattributed.map((r) => r.reasons)).toEqual([
      ["team-player"],
      ["team-player"],
      ["sentinel-player-id"],
      ["missing-player-id"],
      ["team-player"],
    ]);
    expect(result.unattributed.every((r) => r.playerId === null)).toBe(true);
    expect(result.unattributed[0].metrics.map((m) => m.value)).toEqual([3, 0, null]);
    expect(result.players).toEqual([]);
    expect(result.aliases).toEqual([]);
    expect(result.games[0].playerStats).toEqual([]);
    expect(result.excludedAnonymousStatRows).toBe(0);
  });

  test("2000 S.Fernando XX-0000001 retains its tackle and source name without a GSIS guess", () => {
    const row = {
      season: "2000",
      season_type: "REG",
      week: "7",
      game_id: "2000_07_ATL_STL",
      player_id: "XX-0000001",
      player_name: "S.Fernando",
      team: "LA",
      opponent_team: "ATL",
      def_tackles_solo: "1",
    };
    const result = buildSeason(
      input(2000, { schedules: [schedule(row.game_id)], playerStats: [row] }),
    );
    expect(result.unattributed[0]).toMatchObject({
      sourcePlayerId: "XX-0000001",
      playerId: null,
      reasons: ["invalid-player-id"],
      sourceIdentity: { player_name: "S.Fernando" },
      metrics: weeklyMetrics(row),
    });
    expect(result.players).toEqual([]);
  });

  test.each<SourceRow>([{ game_id: "" }, { week: "8" }, { opponent_team: "BUF" }])(
    "unattributed rows still require unambiguous, consistent schedule evidence: %j",
    (extra) => {
      expect(() =>
        buildSeason(
          input(1999, {
            schedules: [schedule(bono.game_id)],
            playerStats: [{ ...bono, ...extra }],
          }),
        ),
      ).toThrow(/schedule/);
    },
  );

  test("1970 LA, STL and BAL are their own franchises, an unknown code stays a source team; old rosters do not imply game or metric coverage", async () => {
    const asset = seasonAssets(1970, false).find((a) => a.dataset === "rosters")!;
    const rows = ["LA", "STL", "BAL", "C-P"].map((team) => ({
      season: "1970",
      team,
      full_name: "Same Name",
      first_name: "Original first",
      last_name: "Original last",
      gsis_id: "",
      espn_id: "",
      pfr_id: "",
    }));
    const file = parquetWriteBuffer({
      columnData: Object.keys(rows[0]).map((name) => ({
        name,
        type: "STRING" as const,
        data: rows.map((r) => r[name as keyof typeof r]),
      })),
    });
    const rosters = await decodeAsset(file, asset, 1970);
    expect(rosters[0]).toMatchObject({
      first_name: "Original first",
      last_name: "Original last",
    });
    expect(new Set(rosters.map((r) => r.source_record_id)).size).toBe(4);
    const result = buildSeason(
      input(1970, {
        rosters,
        teams: [{ team_abbr: "STL", team_name: "Los Angeles Rams" }],
      }),
    );
    // 1970 BAL is the Colts (11), LA the Rams (14) and STL the Cardinals (22):
    // the season-aware crosswalk, never today's meaning of the same code.
    expect(result.teams.map((t) => t.team.id)).toEqual(["11", "14", "22", "historical-1970-C-P"]);
    expect(result.teams.map((t) => t.team.abbreviation)).toEqual(["IND", "LA", "ARI", "C-P"]);
    expect(
      result.teams.every(
        (t) =>
          isFootballId(t.team.id) && t.team.logo === null && t.team.name.endsWith("(source team)"),
      ),
    ).toBe(true);
    expect(
      result.players.every(
        (p) => p.id.startsWith("roster-") && p.games === null && p.passingYards === null,
      ),
    ).toBe(true);
    expect(result.aliases).toEqual([]);
    expect(
      result.season.coverage.every(
        (c) =>
          c.status === "unavailable" &&
          c.expectedGames === null &&
          c.importedGames === 0 &&
          c.gamesWithBoxscore === 0 &&
          c.gamesWithPlays === 0,
      ),
    ).toBe(true);
    expect(result.statistics).toEqual({});
    // Only a team record observed for this very season may name a historical team.
    const named = buildSeason(
      input(1970, {
        rosters,
        teams: [
          {
            season: "1970",
            team_abbr: "STL",
            team_name: "St. Louis Cardinals",
            team_color: "97233F",
          },
          { season: "1971", team_abbr: "LA", team_name: "Wrong season" },
        ],
      }),
    );
    expect(named.teams.map((t) => [t.team.id, t.team.name, t.team.color])).toEqual([
      ["11", "BAL (source team)", null],
      ["14", "LA (source team)", null],
      ["22", "St. Louis Cardinals", "97233F"],
      ["historical-1970-C-P", "C-P (source team)", null],
    ]);
  });

  test("the league's club codes in a roster are the franchise the schedule names", () => {
    const roster = (team: string, n: number): SourceRow => ({
      season: "2010",
      team,
      full_name: `Player ${team} ${n}`,
      gsis_id: `00-00${team.length}${n}${team.charCodeAt(0)}${team.charCodeAt(1)}`.slice(0, 10),
      position: "QB",
    });
    const result = buildSeason(
      input(2010, {
        teams: [
          { team_abbr: "ARI", team_name: "Arizona Cardinals", team_division: "NFC West" },
          { team_abbr: "STL", team_name: "St. Louis Rams", team_division: "NFC West" },
          { team_abbr: "LA", team_name: "Los Angeles Rams", team_division: "NFC West" },
          { team_abbr: "WAS", team_name: "Washington Commanders", team_division: "NFC East" },
        ],
        schedules: [schedule("2010_01_ARI_STL")],
        rosters: [
          roster("ARZ", 1),
          roster("ARZ", 2),
          roster("ARI", 3),
          roster("SL", 4),
          roster("WAS", 5),
        ],
      }),
    );
    // One Arizona and one St. Louis: no team of its own for ARZ or SL.
    expect(result.teams.map((t) => [t.team.id, t.team.name, t.team.abbreviation])).toEqual([
      ["14", "St. Louis Rams", "LA"],
      ["22", "Arizona Cardinals", "ARI"],
      ["28", "Washington Redskins", "WAS"],
    ]);
    expect(result.players.map((p) => p.team).sort()).toEqual(["14", "22", "22", "22", "28"]);
    expect(result.teams.find((t) => t.team.id === "22")!.players).toHaveLength(3);
  });

  test("clubs before 1970 are named, and a surviving one is its franchise", () => {
    const rosters = ["GB", "WAS", "CLE", "NY", "BRK"].map((team, i) => ({
      season: "1940",
      team,
      full_name: `Player ${i}`,
      source_record_id: `roster-${String(i).padStart(20, "0")}`,
    }));
    const result = buildSeason(
      input(1940, {
        rosters,
        // Today's directory: it lends a surviving franchise its mark and colors.
        teams: [
          {
            team_abbr: "GB",
            team_name: "Green Bay Packers",
            team_division: "NFC North",
            team_logo_espn: "https://a.espncdn.com/i/teamlogos/nfl/500/gb.png",
            team_color: "#203731",
          },
          {
            team_abbr: "WAS",
            team_name: "Washington Commanders",
            team_logo_espn: "https://a.espncdn.com/i/teamlogos/nfl/500/wsh.png",
            team_color: "#5A1414",
          },
          { team_abbr: "CLE", team_name: "Cleveland Browns", team_color: "#FF3C00" },
        ],
      }),
    );
    expect(
      result.teams.map((t) => [
        t.team.id,
        t.team.name,
        t.team.abbreviation,
        t.team.division,
        t.team.logo?.slice(-6) ?? null,
        t.team.color,
      ]),
    ).toEqual([
      // CLE is the Rams in 1940, not the Browns: no Browns color leaks in.
      ["14", "Cleveland Rams", "LA", null, null, null],
      ["19", "New York Giants", "NYG", null, null, null],
      // The franchise is today's Washington; its present mark is not theirs.
      ["28", "Washington Redskins", "WAS", null, null, "#5A1414"],
      ["9", "Green Bay Packers", "GB", null, "gb.png", "#203731"],
      ["historical-BRK-30", "Brooklyn Dodgers", "BRK", null, null, null],
    ]);
    expect(result.teams.every((t) => isFootballId(t.team.id))).toBe(true);
  });
});
