import { describe, expect, test } from "vite-plus/test";
import {
  buildSeason,
  consumeSeason,
  type SourceRow,
  type SeasonInput,
  type SeasonProjection,
} from "../../../convex/nflverse/model";
import type { GameProfile, NflGame, NflTeam, TeamProfile } from "../../../src/lib/nfl-types";
import type { PlayerDetailView } from "../../../src/lib/convex-model";
import { statisticsKey } from "../../../src/lib/convex-model";
import { weeklyMetrics } from "../../../convex/nflverse/model_metrics";

const A = "00-0000001",
  B = "00-0000002";
const G1 = "2024_01_KC_BUF",
  G2 = "2024_02_BUF_KC",
  POST = "2024_19_KC_BUF";
function schedule(id = G1, extra: SourceRow = {}): SourceRow {
  const [season, week, away_team, home_team] = id.split("_");
  return {
    season,
    week: String(+week),
    game_id: id,
    game_type: "REG",
    away_team,
    home_team,
    gameday: "2024-09-08",
    gametime: "13:00",
    away_score: "0",
    home_score: "21",
    espn: "401000001",
    ...extra,
  };
}
function stat(extra: SourceRow = {}): SourceRow {
  return {
    season: "2024",
    season_type: "REG",
    week: "1",
    game_id: G1,
    player_id: A,
    team: "KC",
    player_display_name: "José O’Neil",
    position: "QB",
    completions: "10",
    attempts: "20",
    passing_yards: "100",
    passing_tds: "1",
    passing_interceptions: "0",
    ...extra,
  };
}
function sentinel(extra: SourceRow = {}): SourceRow {
  return {
    season: "2024",
    season_type: "REG",
    week: "1",
    game_id: G1,
    team: "KC",
    player_id: "0",
    player_name: "",
    player_display_name: "",
    position: "",
    headshot_url: "",
    def_tackles_solo: "1",
    def_sacks: "1",
    def_qb_hits: "0",
    def_tds: "",
    ...extra,
  };
}
function fixture(extra: Partial<SeasonInput> = {}): SeasonInput {
  return {
    season: 2024,
    retrievedAt: "2025-02-10T00:00:00Z",
    teams: [
      {
        team_abbr: "KC",
        team_name: "Kansas City Chiefs",
        team_conf: "AFC",
        team_division: "AFC West",
        team_color: "#E31837",
      },
      {
        team_abbr: "BUF",
        team_name: "Buffalo Bills",
        team_conf: "AFC",
        team_division: "AFC East",
      },
    ],
    players: [
      {
        gsis_id: A,
        espn_id: "000123",
        pfr_id: "ONeiJo00",
        display_name: "José O’Neil",
        position: "QB",
        last_season: "2024",
        latest_team: "KC",
      },
    ],
    rosters: [
      {
        season: "2024",
        gsis_id: A,
        espn_id: "123",
        team: "KC",
        full_name: "José O’Neil",
        position: "QB",
        height: "73.333333",
        jersey_number: "0",
      },
    ],
    schedules: [schedule()],
    playerStats: [stat()],
    teamStats: [],
    sources: [
      {
        name: "nflverse stats_player",
        url: "https://example.org/stats_player_week_2024.parquet",
        retrievedAt: "2025-02-09T00:00:00Z",
        rows: 1,
        license: "CC-BY-4.0; original attribution",
      },
    ],
    ...extra,
  };
}
function view<T>(projection: SeasonProjection, key: string): T {
  const [kind, id] = key.split("/");
  const result =
    kind === "players"
      ? projection.players
      : kind === "teams"
        ? projection.teams.map((p) => p.team)
        : kind === "games"
          ? projection.games.map((p) => p.game)
          : kind === "player"
            ? projection.details.find((p) => p.playerId === id)?.detail
            : kind === "team"
              ? projection.teams.find((p) => p.team.id === id)
              : projection.games.find((p) => p.game.id === id);
  if (!result) throw new Error(`Missing test projection: ${key}`);
  return result as T;
}
function observations(projection: SeasonProjection, key: string, type = 2, team = "") {
  return projection.statistics[statisticsKey(key, 2024, type, team)] ?? [];
}

describe("source season projection", () => {
  test("retains explicit anonymous sentinel production privately by source-row ordinal", () => {
    const baseline = fixture({
      teamStats: [sentinel({ def_sacks: "9", def_tackles_solo: "10" })],
    });
    const before = buildSeason(baseline);
    const source = {
      ...baseline,
      playerStats: [
        sentinel({ season: "1999" }), // Ordinals are before season filtering.
        stat(),
        sentinel(),
        sentinel(), // Identical observations remain distinct, not summed or merged.
      ],
    };
    const snapshot = JSON.stringify(source);
    const result = buildSeason(source);
    expect(JSON.stringify(source)).toBe(snapshot);
    expect(result.unattributed).toEqual(
      [2, 3].map((sourceRowOrdinal) => ({
        gameId: G1,
        teamId: "12",
        playerId: null,
        sourceRowOrdinal,
        sourcePlayerId: "0",
        sourceDataset: "playerStats",
        reasons: ["sentinel-player-id"],
        sourceIdentity: {
          season: "2024",
          season_type: "REG",
          week: "1",
          game_id: G1,
          team: "KC",
          player_id: "0",
          player_name: "",
          player_display_name: "",
          position: "",
          headshot_url: "",
        },
        metrics: weeklyMetrics(sentinel()),
      })),
    );
    expect(result.unattributed[0].metrics.map((m) => [m.key, m.value])).toEqual([
      ["soloTackles", 1],
      ["sacks", 1],
      ["QBHits", 0],
      ["defensiveTouchdowns", null],
    ]);
    expect(result.season.unattributedPlayerStats).toBe(2);
    expect(result.excludedAnonymousStatRows).toBe(0);
    for (const key of [
      "players",
      "details",
      "names",
      "aliases",
      "games",
      "teams",
      "statistics",
      "aggregates",
    ] as const)
      expect(result[key]).toEqual(before[key]);
    expect(result.season.coverage).toEqual(before.season.coverage);
    expect(result.season.coverage.find((c) => c.seasonType === 2)?.status).toBe("partial");
  });
  test("keeps zero and unknown sentinel metrics instead of excluding or filling them", () => {
    const result = buildSeason(
      fixture({
        playerStats: [sentinel({ def_sacks: "0", def_tackles_solo: "NA" })],
      }),
    );
    expect(result.unattributed[0].metrics).toEqual(
      weeklyMetrics(sentinel({ def_sacks: "0", def_tackles_solo: "NA" })),
    );
    expect(result.excludedAnonymousStatRows).toBe(0);
    expect(result.players[0].games).toBeNull();
    expect(result.games[0].playerStats).toEqual([]);
    expect(result.aggregates).toEqual([]);
    expect(result.statistics).toEqual({});
  });
  test.each(["bad", "00", "0.0", "00-000001", "0s-00000001"])(
    "retains unsupported populated weekly ID %j without creating a player",
    (player_id) => {
      const result = buildSeason(fixture({ playerStats: [sentinel({ player_id })] }));
      expect(result.unattributed[0]).toMatchObject({
        playerId: null,
        sourcePlayerId: player_id,
        reasons: ["invalid-player-id"],
      });
      expect(result.games[0].playerStats).toEqual([]);
    },
  );
  test.each([
    "gsis_id",
    "espn_id",
    "pfr_id",
    "gsis_it_id",
    "esb_id",
    "source_record_id",
    "player_name",
    "player_display_name",
    "full_name",
    "display_name",
    "name",
    "first_name",
    "last_name",
    "position",
    "position_group",
    "headshot_url",
    "headshot",
    "birth_date",
    "jersey_number",
    "height",
    "weight",
    "college",
    "college_name",
    "status",
  ])("retains a sentinel's nonempty %s without inferring a person", (key) => {
    const result = buildSeason(fixture({ playerStats: [sentinel({ [key]: "present" })] }));
    expect(result.unattributed[0].sourceIdentity[key]).toBe("present");
    expect(result.unattributed[0].playerId).toBeNull();
    expect(result.games[0].playerStats).toEqual([]);
  });
  test.each<SourceRow>([
    { game_id: "2024_02_BUF_KC" },
    { week: "2" },
    { season_type: "POST" },
    { team: "ATL" },
    { opponent_team: "ATL" },
  ])("validates schedule linkage before retaining a sentinel: %j", (extra) => {
    expect(() => buildSeason(fixture({ playerStats: [sentinel(extra)] }))).toThrow(/schedule/);
  });
  test("real weekly IDs stay attributed even without descriptors", () => {
    const result = buildSeason(fixture({ playerStats: [sentinel({ player_id: A })] }));
    expect(result.unattributed).toEqual([]);
    expect(result.players[0].games).toBe(1);
    expect(result.games[0].playerStats[0].player.id).toBe(A);
  });
  test("consuming a shallow container releases sources without cloning or mutating rows", () => {
    const source = fixture();
    const snapshot = JSON.stringify(source);
    const owned = { ...source };
    const output = consumeSeason(owned);
    expect(output).toEqual(buildSeason(source));
    expect(JSON.stringify(source)).toBe(snapshot);
    for (const key of [
      "players",
      "rosters",
      "playerStats",
      "teamStats",
      "plays",
      "teams",
      "schedules",
    ] as const)
      expect(owned[key]).toEqual([]);
    // Histories and game records share the same immutable metric values.
    expect(output.details[0].detail.gameStats[0].metrics).toBe(
      output.games[0].playerStats[0].metrics,
    );
  });
  test("publishes only season-owned views with unchanged source attribution and native IDs", () => {
    const input = fixture();
    const snapshot = JSON.stringify(input);
    const output = buildSeason(input);
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(output.details.map((p) => p.playerId)).toEqual([A]);
    expect(output.games.map((p) => p.game.id)).toEqual([G1]);
    expect(output.teams.map((p) => p.team.id)).toEqual(["12", "2"]);
    expect(output).not.toHaveProperty("views");
    expect(output.season).toMatchObject({
      season: 2024,
      updatedAt: input.retrievedAt,
      sources: input.sources,
    });
    expect(output.players[0]).toMatchObject({
      id: A,
      team: "12",
      jersey: 0,
      height: `6' 1.33\"`,
      passingYards: 100,
      games: 1,
      rating: null,
    });
    expect(output.aliases).toEqual(
      expect.arrayContaining([
        { kind: "player", alias: "123", target: A },
        { kind: "player", alias: "espn-123", target: A },
        { kind: "player", alias: "pfr-ONeiJo00", target: A },
        { kind: "game", alias: "401000001", target: G1 },
      ]),
    );
    expect(output.names).toEqual([{ playerId: A, searchName: "joseoneil jose o neil" }]);
    for (const data of [...output.games, ...output.teams, ...output.details.map((p) => p.detail)])
      expect(data.sources).toEqual(input.sources);
    expect(Object.keys(output.statistics).some((key) => key.includes("/0/"))).toBe(false);
    // All values are JSON/Convex-safe; no undefined, NaN, Dates, Maps or Infinity.
    expect(JSON.parse(JSON.stringify(output))).toEqual(output);
  });

  test.each(["", " ", "NA", "N/A", "NULL", "NaN", "Infinity", "-Infinity", "garbage", "1e999"])(
    "preserves missing numeric %j, never zero",
    (missing) => {
      const output = buildSeason(
        fixture({
          playerStats: [
            stat({
              passing_yards: missing,
              passing_tds: "0",
              carries: "0",
              rushing_yards: "0",
            }),
          ],
        }),
      );
      expect(output.players[0]).toMatchObject({
        passingYards: null,
        passingTds: 0,
        rushingYards: 0,
        games: 1,
        rating: null,
      });
      expect(observations(output, "passingYards")).toEqual([]);
      expect(observations(output, "passingTds")[0]).toMatchObject({
        value: 0,
        perGame: 0,
      });
      const detail = view<PlayerDetailView>(output, `player/${A}/2024`);
      expect(detail.metrics.find((m) => m.key === "passingYards")?.value).toBeNull();
      expect(detail.metrics.some((m) => m.key === "passerRating")).toBe(false);
    },
  );

  test("roster-only players have unknown games and totals, not inferred zero appearances", () => {
    const output = buildSeason(fixture({ playerStats: [], schedules: [] }));
    expect(output.players[0]).toMatchObject({
      games: null,
      passingYards: null,
      fantasyPoints: null,
      rating: null,
    });
    expect(output.statistics).toEqual({});
    expect(
      output.season.coverage.every((c) => c.status === "unavailable" && c.expectedGames === null),
    ).toBe(true);
    const team = view<TeamProfile>(output, "team/12/2024");
    expect(team.metrics.every((m) => m.value === null)).toBe(true);
  });

  test("sums only observed values but per-game counts all recorded appearances", () => {
    const output = buildSeason(
      fixture({
        schedules: [schedule(), schedule(G2, { gameday: "2024-09-15", espn: "401000002" })],
        playerStats: [
          stat({ passing_yards: "50" }),
          stat({
            game_id: G2,
            week: "2",
            passing_yards: "NA",
            passing_tds: "0",
          }),
        ],
      }),
    );
    expect(output.players[0]).toMatchObject({
      games: 2,
      passingYards: 50,
      passingTds: 1,
    });
    expect(observations(output, "passingYards")[0]).toMatchObject({
      value: 50,
      perGame: 25,
    });
    expect(observations(output, "yardsPerPassAttempt")).toEqual([]);
    expect(
      view<PlayerDetailView>(output, `player/${A}/2024`).metrics.some(
        (m) => m.key === "passerRating",
      ),
    ).toBe(false);
  });

  test("traded players have season totals and strictly team-scoped production and appearances", () => {
    const output = buildSeason(
      fixture({
        rosters: [
          fixture().rosters[0],
          {
            season: "2024",
            gsis_id: A,
            full_name: "José O’Neil",
            team: "BUF",
            position: "QB",
          },
        ],
        schedules: [schedule(), schedule(G2, { gameday: "2024-09-15", espn: "401000002" })],
        playerStats: [
          stat({ passing_yards: "100" }),
          stat({ game_id: G2, week: "2", team: "BUF", passing_yards: "300" }),
        ],
      }),
    );
    expect(output.players[0]).toMatchObject({
      team: "2",
      games: 2,
      passingYards: 400,
    });
    const chiefs = view<TeamProfile>(output, "team/12/2024"),
      bills = view<TeamProfile>(output, "team/2/2024");
    expect(chiefs).toMatchObject({
      rosterStatsScope: "team",
      seasonHistory: [],
      historyCoverage: "partial",
    });
    expect(chiefs.players[0]).toMatchObject({
      team: "12",
      games: 1,
      passingYards: 100,
    });
    expect(bills.players[0]).toMatchObject({
      team: "2",
      games: 1,
      passingYards: 300,
    });
    expect(observations(output, "passingYards")[0]).toMatchObject({
      value: 400,
      perGame: 200,
      team: "BUF",
    });
    expect(observations(output, "passingYards", 2, "KC")[0]).toMatchObject({
      value: 100,
      perGame: 100,
      team: "KC",
    });
    expect(observations(output, "passingYards", 2, "BUF")[0]).toMatchObject({
      value: 300,
      perGame: 300,
      team: "BUF",
    });
  });

  test("REG/POST/PRE are distinct even when week numbers repeat", () => {
    const pre = "2024_01_BUF_KC";
    const output = buildSeason(
      fixture({
        schedules: [
          schedule(pre, {
            game_type: "PRE",
            gameday: "2024-08-08",
            espn: "401000000",
          }),
          schedule(),
          schedule(POST, {
            game_type: "WC",
            gameday: "2025-01-12",
            espn: "401000003",
          }),
        ],
        playerStats: [
          stat({ game_id: pre, season_type: "PRE", passing_yards: "500" }),
          stat(),
          stat({
            game_id: POST,
            season_type: "POST",
            week: "19",
            passing_yards: "900",
          }),
        ],
      }),
    );
    expect(output.players[0]).toMatchObject({ passingYards: 100, games: 1 });
    expect(observations(output, "passingYards")[0].value).toBe(100);
    expect(observations(output, "passingYards", 3)[0].value).toBe(900);
    expect(observations(output, "passingYards", 1)).toEqual([]);
    expect(
      view<PlayerDetailView>(output, `player/${A}/2024`).games.map((g) => g.seasonType),
    ).toEqual(["PRE", "REG", "POST"]);
    expect(view<TeamProfile>(output, "team/12/2024").players[0].passingYards).toBe(100);
    expect(output.season.coverage.map((c) => c.importedGames)).toEqual([1, 1, 1]);
  });

  test.each<SourceRow>([
    {},
    { passing_yards: "999" },
    { team: "BUF" },
    { game_id: "", team: "KC", recent_team: "KC" },
  ])(
    "duplicate player weekly identity fails closed, including changed totals/team: %j",
    (change) => {
      expect(() => buildSeason(fixture({ playerStats: [stat(), stat(change)] }))).toThrow(
        /Duplicate player weekly identity/,
      );
    },
  );
  test("duplicate team and schedule identities fail closed", () => {
    const row = {
      season: "2024",
      season_type: "REG",
      week: "1",
      game_id: G1,
      team: "KC",
      passing_yards: "100",
    };
    expect(() =>
      buildSeason(fixture({ teamStats: [row, { ...row, passing_yards: "999" }] })),
    ).toThrow(/Duplicate team weekly identity/);
    expect(() => buildSeason(fixture({ schedules: [schedule(), schedule()] }))).toThrow(
      /Duplicate schedule game_id/,
    );
  });

  test("schedule IDs, score zeros and Eastern summer/winter times survive projection", () => {
    const output = buildSeason(
      fixture({
        schedules: [
          schedule(),
          schedule(G2, {
            gameday: "2024-11-10",
            gametime: "20:20",
            home_score: "",
            away_score: "NA",
            espn: "401000002",
          }),
        ],
      }),
    );
    const games = view<NflGame[]>(output, "games/2024");
    expect(games[0]).toMatchObject({
      id: G1,
      date: "2024-09-08T17:00:00Z",
      homeTeam: "2",
      awayTeam: "12",
      awayScore: 0,
      completed: true,
    });
    expect(games[1]).toMatchObject({
      id: G2,
      date: "2024-11-11T01:20:00Z",
      awayScore: null,
      homeScore: null,
      completed: false,
    });
    expect(view<GameProfile>(output, `game/${G1}`).game.id).toBe(G1);
    expect(
      view<TeamProfile>(output, "team/12/2024").metrics.find((m) => m.key === "points_for")?.value,
    ).toBe(0);
    expect(
      buildSeason(fixture({ schedules: [schedule(G1, { gametime: "" })] })).games.map(
        (p) => p.game,
      ),
    ).toMatchObject([{ date: "2024-09-08" }]);
  });

  test("older weekly sources without game_id resolve only an exact schedule match", () => {
    const row = stat({
      game_id: "",
      team: "",
      recent_team: "KC",
      interceptions: "2",
    });
    delete row.passing_interceptions;
    const output = buildSeason(fixture({ playerStats: [row] }));
    expect(output.players[0].interceptions).toBe(2);
    expect(view<PlayerDetailView>(output, `player/${A}/2024`).gameStats[0].gameId).toBe(G1);
    const conflict = schedule("2024_01_KC_NE", { espn: "401000010" });
    expect(() =>
      buildSeason(fixture({ schedules: [schedule(), conflict], playerStats: [row] })),
    ).toThrow(/ambiguous schedule/);
  });

  test.each<SourceRow>([
    { game_id: "2024_02_KC_BUF" },
    { team: "NE" },
    { week: "2" },
    { season_type: "POST" },
    { opponent_team: "NE" },
  ])("weekly rows cannot override their schedule identity: %j", (change) => {
    expect(() => buildSeason(fixture({ playerStats: [stat(change)] }))).toThrow(/schedule/);
  });
  test.each<SourceRow>([
    { game_type: "UNKNOWN" },
    { game_id: "401000001" },
    { game_id: "2024_01_BUF_KC" },
    { gameday: "2024-02-30" },
    { gametime: "25:00" },
  ])("invalid schedule identity/type/time fails closed: %j", (change) => {
    expect(() => buildSeason(fixture({ schedules: [schedule(G1, change)] }))).toThrow();
  });

  test("ambiguous external IDs are not aliases and never merge native players", () => {
    const input = fixture();
    const output = buildSeason(
      fixture({
        players: [
          ...input.players,
          {
            gsis_id: B,
            espn_id: "123",
            pfr_id: "ONeiJo00",
            display_name: "Other player",
            last_season: "2024",
          },
        ],
      }),
    );
    expect(output.players.map((p) => p.id).sort()).toEqual([A, B]);
    expect(output.aliases.filter((a) => a.kind === "player")).toEqual([]);
    expect(() =>
      buildSeason(
        fixture({
          players: input.players,
          rosters: [{ season: "2024", full_name: "Only a name", team: "KC" }],
        }),
      ),
    ).toThrow(/Roster identity unavailable/);
  });
  test("PFR/ESPN roster IDs stay stable, and shared source aliases resolve to a GSIS ID", () => {
    const input = fixture();
    const output = buildSeason(
      fixture({
        rosters: [
          {
            season: "2024",
            espn_id: "123",
            team: "KC",
            full_name: "José O’Neil",
          },
          {
            season: "2024",
            espn_id: "456",
            team: "KC",
            full_name: "ESPN only",
          },
          {
            season: "2024",
            pfr_id: "OnlyPf00",
            team: "KC",
            full_name: "PFR only",
          },
        ],
      }),
    );
    expect(output.players.map((p) => p.id).sort()).toEqual([A, "espn-456", "pfr-OnlyPf00"]);
    expect(output.aliases).toContainEqual({
      kind: "player",
      alias: "456",
      target: "espn-456",
    });
    expect(input.players[0].espn_id).toBe("000123");
  });
  test.each<SourceRow>([
    { gsis_it_id: "58115", esb_id: "FLU097161" },
    { gsis_it_id: "00058115" },
    { esb_id: "FLU097161" },
    { gsis_id: "FLU097161" },
  ])(
    "source identifiers retain roster-only players without invented statistics: %j",
    (identifiers) => {
      const output = buildSeason(
        fixture({
          players: [],
          schedules: [],
          playerStats: [],
          rosters: [
            {
              season: "2024",
              full_name: "Tra Fluellen",
              team: "NO",
              ...identifiers,
            },
          ],
        }),
      );
      expect(output.players).toHaveLength(1);
      expect(output.players[0]).toMatchObject({
        id: identifiers.gsis_it_id ? "gsis-it-58115" : "esb-FLU097161",
        name: "Tra Fluellen",
        team: "18",
        games: null,
        passingYards: null,
      });
    },
  );
  test("same-name roster observations stay separate, without aliases or invented statistics", () => {
    const locals = ["roster-" + "a".repeat(20), "roster-" + "b".repeat(20)];
    const output = buildSeason(
      fixture({
        players: [],
        schedules: [],
        playerStats: [],
        rosters: locals.map((source_record_id) => ({
          season: "2024",
          team: "KC",
          full_name: "Same Name",
          source_record_id,
          gsis_id: "NA",
          gsis_it_id: "",
          esb_id: "N/A",
          espn_id: "null",
          pfr_id: "\\N",
        })),
      }),
    );
    expect(output.players.map((p) => p.id)).toEqual(locals);
    expect(output.players.every((p) => p.games === null && p.passingYards === null)).toBe(true);
    expect(output.aliases).toEqual([]);
    expect(output.statistics).toEqual({});
    expect(output.aggregates).toEqual([]);
    expect(output.teams[0].players.map((p) => p.id)).toEqual(locals);
  });
  test.each<[SourceRow, string]>([
    [{ gsis_id: A }, A],
    [{ gsis_id: "BLA012345" }, "esb-BLA012345"],
    [{ gsis_it_id: "58115" }, "gsis-it-58115"],
    [{ esb_id: "FLU097161" }, "esb-FLU097161"],
    [{ espn_id: "123" }, "espn-123"],
    [{ pfr_id: "OnlyPf00" }, "pfr-OnlyPf00"],
  ])("provider identity %j takes priority over an observation-local ID", (ids, expected) => {
    const local = "roster-" + "a".repeat(20);
    const output = buildSeason(
      fixture({
        players: [],
        schedules: [],
        playerStats: [],
        rosters: [{ season: "2024", team: "KC", source_record_id: local, ...ids }],
      }),
    );
    expect(output.players.map((p) => p.id)).toEqual([expected]);
    expect(output.aliases.some((a) => a.alias === local || a.target === local)).toBe(false);
  });
  test("ambiguous provider IDs never fall back to local roster IDs", () => {
    expect(() =>
      buildSeason(
        fixture({
          players: [
            { gsis_id: A, espn_id: "123" },
            { gsis_id: B, espn_id: "123" },
          ],
          schedules: [],
          playerStats: [],
          rosters: [
            {
              season: "2024",
              team: "KC",
              espn_id: "123",
              source_record_id: "roster-" + "a".repeat(20),
            },
          ],
        }),
      ),
    ).toThrow(/Roster identity unavailable or ambiguous/);
  });
  test.each<SourceRow>([
    { gsis_id: "bad-id" },
    { gsis_it_id: "0" },
    { esb_id: "bad-id" },
    { espn_id: "-1" },
    { pfr_id: "../bad" },
  ])("nonempty invalid provider ID %j cannot be hidden by a local ID", (ids) => {
    expect(() =>
      buildSeason(
        fixture({
          players: [],
          schedules: [],
          playerStats: [],
          rosters: [
            {
              season: "2024",
              team: "KC",
              source_record_id: "roster-" + "a".repeat(20),
              ...ids,
            },
          ],
        }),
      ),
    ).toThrow(/Roster identity unavailable/);
  });
  test.each([
    "",
    "roster-" + "a".repeat(19),
    "roster-" + "a".repeat(21),
    "roster-" + "A".repeat(20),
    "roster-" + "g".repeat(20),
    "roster-../../invalid",
    " roster-" + "a".repeat(20),
    "00-0000001",
  ])("malformed local ID %j fails closed", (source_record_id) => {
    expect(() =>
      buildSeason(
        fixture({
          players: [],
          schedules: [],
          playerStats: [],
          rosters: [{ season: "2024", team: "KC", source_record_id }],
        }),
      ),
    ).toThrow(/Roster identity unavailable/);
  });
  test("duplicate observation-local IDs fail instead of merging roster records", () => {
    const row = {
      season: "2024",
      team: "KC",
      source_record_id: "roster-" + "a".repeat(20),
    };
    expect(() =>
      buildSeason(
        fixture({
          players: [],
          schedules: [],
          playerStats: [],
          rosters: [row, row],
        }),
      ),
    ).toThrow(/Duplicate roster observation identity/);
  });
  test("a local roster observation cannot inherit same-name weekly production", () => {
    const local = "roster-" + "a".repeat(20);
    const output = buildSeason(
      fixture({
        rosters: [
          {
            season: "2024",
            team: "KC",
            full_name: "José O’Neil",
            source_record_id: local,
          },
        ],
      }),
    );
    expect(output.players.find((p) => p.id === local)).toMatchObject({
      games: null,
      passingYards: null,
    });
    expect(output.players.find((p) => p.id === A)).toMatchObject({
      games: 1,
      passingYards: 100,
    });
    expect(output.aliases.some((a) => a.target === local)).toBe(false);
  });
  test("stable fallback crosswalks reconcile across rows without matching names", () => {
    const output = buildSeason(
      fixture({
        schedules: [],
        playerStats: [],
        players: [
          {
            gsis_it_id: "58115",
            esb_id: "FLU097161",
            display_name: "Different provider name",
          },
        ],
        rosters: [
          {
            season: "2024",
            full_name: "Same Name",
            team: "NO",
            esb_id: "FLU097161",
          },
          {
            season: "2024",
            full_name: "Same Name",
            team: "NO",
            gsis_it_id: "58116",
            esb_id: "FLU097162",
          },
        ],
      }),
    );
    expect(output.players.map((p) => p.id).sort()).toEqual(["gsis-it-58115", "gsis-it-58116"]);
    expect(output.aliases).toContainEqual({
      kind: "player",
      alias: "esb-FLU097161",
      target: "gsis-it-58115",
    });
  });
  test("new source crosswalks resolve to GSIS but ambiguous crosswalks fail closed", () => {
    const input = fixture({
      players: [{ gsis_id: A, gsis_it_id: "58115", esb_id: "FLU097161" }],
      rosters: [{ season: "2024", team: "NO", gsis_it_id: "58115" }],
      playerStats: [],
      schedules: [],
    });
    expect(buildSeason(input).players.map((p) => p.id)).toEqual([A]);
    input.players.push({ gsis_id: B, gsis_it_id: "58115" });
    expect(() => buildSeason(input)).toThrow(/Roster identity unavailable/);
    input.players = [
      { gsis_it_id: "58115", esb_id: "FLU097161" },
      { gsis_it_id: "58116", esb_id: "FLU097161" },
    ];
    input.rosters = [{ season: "2024", team: "NO", esb_id: "FLU097161" }];
    expect(() => buildSeason(input)).toThrow(/Roster identity unavailable/);
  });
  test.each<SourceRow>([
    { gsis_it_id: "0" },
    { gsis_it_id: "-1" },
    { gsis_it_id: "1e5" },
    { esb_id: "Not a stable ID" },
  ])("malformed fallback IDs cannot become name-only identities: %j", (ids) => {
    expect(() =>
      buildSeason(
        fixture({
          rosters: [{ season: "2024", full_name: "Tra Fluellen", team: "NO", ...ids }],
        }),
      ),
    ).toThrow(/Roster identity unavailable/);
  });
  test("blank-ID WEEK observations retain zeros, nulls and identity evidence privately", () => {
    const anonymous = {
      season: "2024",
      season_type: "REG",
      week: "1",
      game_id: G1,
      team: "KC",
      player_id: "",
      player_name: "",
      position: "",
      passing_yards: "0",
      attempts: "0",
    };
    const output = buildSeason(fixture({ playerStats: [stat(), anonymous] }));
    expect(output.excludedAnonymousStatRows).toBe(0);
    expect(output.unattributed).toHaveLength(1);
    expect(output.players).toHaveLength(1);
    expect(output.players[0].games).toBe(1);
    const incomplete: SourceRow[] = [
      { passing_yards: "1" },
      { passing_yards: "" },
      { player_name: "Unknown player" },
      { source_record_id: "roster-" + "a".repeat(20) },
      { position: "QB" },
    ];
    for (const extra of incomplete) {
      const row = { ...anonymous, ...extra };
      const result = buildSeason(fixture({ playerStats: [row] }));
      expect(result.unattributed[0]).toMatchObject({
        sourcePlayerId: null,
        playerId: null,
        reasons: ["missing-player-id"],
        metrics: weeklyMetrics(row),
      });
      expect(result.games[0].playerStats).toEqual([]);
    }
  });
  test("0s native IDs remain distinct from 00 IDs through weekly observations", () => {
    const special = "0s-0000001";
    const output = buildSeason(
      fixture({
        rosters: [
          {
            gsis_id: special,
            season: "2024",
            team: "KC",
            full_name: "Special native ID",
          },
        ],
        playerStats: [stat(), stat({ player_id: special })],
      }),
    );
    expect(output.players.map((p) => p.id).sort()).toEqual([A, special]);
    expect(output.players.every((p) => p.passingYards === 100)).toBe(true);
  });
  test("duplicate ESPN game aliases are omitted, not assigned arbitrarily", () => {
    const output = buildSeason(fixture({ schedules: [schedule(), schedule(G2)] }));
    expect(output.aliases.some((a) => a.kind === "game")).toBe(false);
  });

  test("team stats use source team totals, never player sums, and REG records exclude POST", () => {
    const output = buildSeason(
      fixture({
        schedules: [
          schedule(),
          schedule(POST, {
            game_type: "POST",
            gameday: "2025-01-12",
            espn: "401000003",
            away_score: "100",
          }),
        ],
        teamStats: [
          {
            season: "2024",
            season_type: "REG",
            game_id: G1,
            team: "KC",
            passing_yards: "250",
            def_sacks: "0",
            rushing_yards: "NA",
          },
          {
            season: "2024",
            season_type: "POST",
            game_id: POST,
            team: "KC",
            passing_yards: "900",
          },
        ],
      }),
    );
    const profile = view<TeamProfile>(output, "team/12/2024");
    expect(profile.metrics.find((m) => m.key === "passingYards")?.value).toBe(250);
    expect(profile.metrics.find((m) => m.key === "rushingYards")?.value).toBeNull();
    expect(profile.metrics.find((m) => m.key === "games")?.value).toBe(1);
    expect(profile.metrics.find((m) => m.key === "points_for")?.value).toBe(0);
    expect(view<GameProfile>(output, `game/${POST}`).teamStats[0].metrics[0].value).toBe(900);
    expect(output.season.coverage.every((c) => c.status !== "complete")).toBe(true);
  });

  test("derived rates are weighted from observed inputs and retain qualification", () => {
    const output = buildSeason(
      fixture({
        schedules: [schedule(), schedule(G2, { gameday: "2024-09-15", espn: "401000002" })],
        playerStats: [
          stat({ completions: "30", attempts: "50", passing_yards: "200" }),
          stat({
            game_id: G2,
            week: "2",
            completions: "50",
            attempts: "100",
            passing_yards: "600",
          }),
        ],
      }),
    );
    expect(observations(output, "completionPercentage")[0]).toMatchObject({
      value: (80 / 150) * 100,
      qualified: true,
    });
    expect(observations(output, "yardsPerPassAttempt")[0].value).toBe(800 / 150);
    expect(observations(buildSeason(fixture()), "completionPercentage")[0].qualified).toBe(false);
    expect(
      view<PlayerDetailView>(output, `player/${A}/2024`).metrics.find(
        (m) => m.key === "passerRating",
      )?.value,
    ).toBeGreaterThan(0);
    expect(
      observations(
        buildSeason(fixture({ playerStats: [stat({ attempts: "0" })] })),
        "completionPercentage",
      ),
    ).toEqual([]);
  });

  test("optional plays are ordered, bounded, schedule-owned and do not override scores", () => {
    const output = buildSeason(
      fixture({
        plays: [
          {
            game_id: G1,
            season: "2024",
            play_id: "20.0",
            desc: "Touchdown",
            qtr: "1",
            time: "10:30",
            touchdown: "1",
            home_score: "99",
          },
          {
            game_id: G1,
            season: "2024",
            play_id: "10",
            desc: "No score",
            qtr: "NA",
            time: "",
          },
          {
            game_id: G1,
            season: "2024",
            play_id: "30",
            desc: "Deleted",
            play_deleted: "1",
          },
        ],
      }),
    );
    const game = view<GameProfile>(output, `game/${G1}`);
    expect(game.game.homeScore).toBe(21);
    expect(game.plays).toEqual([
      {
        id: "10",
        text: "No score",
        period: null,
        clock: null,
        scoringPlay: false,
      },
      {
        id: "20",
        text: "Touchdown",
        period: 1,
        clock: "10:30",
        scoringPlay: true,
      },
    ]);
    expect(output.season.coverage.find((c) => c.seasonType === 2)).toMatchObject({
      status: "partial",
      gamesWithPlays: 1,
    });
    expect(view<GameProfile>(buildSeason(fixture()), `game/${G1}`).plays).toEqual([]);
    const play = { game_id: G1, play_id: "1" };
    expect(() => buildSeason(fixture({ plays: [play, play] }))).toThrow(/Duplicate play identity/);
    expect(() => buildSeason(fixture({ plays: [{ game_id: "absent", play_id: "1" }] }))).toThrow(
      /no schedule/,
    );
    expect(() =>
      buildSeason(
        fixture({
          plays: Array.from({ length: 1001 }, (_, i) => ({
            game_id: G1,
            play_id: String(i),
          })),
        }),
      ),
    ).toThrow(/exceeds contract/);
  });

  test("out-of-season observations and current biography do not leak into past season", () => {
    const output = buildSeason(
      fixture({
        players: [
          {
            gsis_id: A,
            display_name: "José O’Neil",
            latest_team: "BUF",
            last_season: "2026",
            jersey_number: "9",
            status: "RET",
            college_name: "College",
          },
        ],
        rosters: [],
        playerStats: [stat(), stat({ season: "2023", passing_yards: "99999" })],
        schedules: [schedule(), schedule("2023_01_KC_BUF")],
      }),
    );
    expect(output.players[0]).toMatchObject({
      team: "12",
      status: null,
      jersey: null,
      college: "College",
      passingYards: 100,
    });
    expect(view<NflGame[]>(output, "games/2024")).toHaveLength(1);
    expect(view<NflTeam[]>(output, "teams/2024")).toHaveLength(2);
  });

  test("historical team aliases retain native game IDs and use question-compatible team keys", () => {
    const gameId = "2024_01_LAR_WSH";
    const output = buildSeason(
      fixture({
        teams: [
          { team_abbr: "LA", team_name: "Los Angeles Rams" },
          { team_abbr: "WAS", team_name: "Washington Commanders" },
        ],
        players: [],
        rosters: [],
        schedules: [schedule(gameId)],
        playerStats: [stat({ game_id: gameId, team: "LA" })],
      }),
    );
    expect(view<NflTeam[]>(output, "teams/2024")).toMatchObject([
      { id: "14", abbreviation: "LA" },
      { id: "28", abbreviation: "WAS" },
    ]);
    expect(view<NflGame[]>(output, "games/2024")[0].id).toBe(gameId);
    expect(observations(output, "passingYards", 2, "LA")[0]).toMatchObject({
      team: "LA",
      value: 100,
    });
    expect(observations(output, "passingYards", 2, "LAR")).toEqual([]);
  });

  test("counting-stat labels are not overwritten by rates using the same numerator", () => {
    expect(weeklyMetrics({ passing_yards: "100", completions: "10", fg_made: "1" })).toMatchObject([
      { key: "completions", label: "Completions" },
      { key: "passingYards", label: "Passing yards" },
      { key: "fieldGoalsMade", label: "Field goals made" },
    ]);
  });

  test("all-null boxes do not imply boxscore coverage or a zero-valued statistic", () => {
    const row = stat();
    for (const column of [
      "passing_yards",
      "attempts",
      "completions",
      "passing_tds",
      "passing_interceptions",
    ])
      row[column] = "NA";
    const output = buildSeason(
      fixture({
        playerStats: [row],
        teamStats: [{ game_id: G1, team: "KC", passing_yards: "NA" }],
      }),
    );
    expect(output.season.coverage.find((c) => c.seasonType === 2)).toMatchObject({
      gamesWithBoxscore: 0,
      status: "partial",
    });
    expect(output.statistics).toEqual({});
    expect(output.players[0]).toMatchObject({
      games: 1,
      passingYards: null,
      rating: null,
    });
  });

  test("non-finite aggregate totals fail instead of serializing to misleading null", () => {
    expect(() =>
      buildSeason(
        fixture({
          schedules: [schedule(), schedule(G2, { espn: "401000002" })],
          playerStats: [
            stat({ passing_yards: "1e308" }),
            stat({ game_id: G2, week: "2", passing_yards: "1e308" }),
          ],
        }),
      ),
    ).toThrow(/Non-finite aggregate/);
  });

  test("unprovided enrichment is not fabricated from arbitrary source columns", () => {
    const output = buildSeason(
      fixture({
        playerStats: [
          stat({
            ngs_passing_avg_time_to_throw: "2.5",
            pfr_passing_pressure_pct: "10",
            offense_snaps: "60",
          }),
        ],
      }),
    );
    expect(Object.keys(output.statistics).some((k) => /ngs_|pfr_|Snaps/.test(k))).toBe(false);
    expect(
      view<PlayerDetailView>(output, `player/${A}/2024`).metrics.some((m) =>
        /ngs_|pfr_|Snaps/.test(m.key),
      ),
    ).toBe(false);
  });

  test("core mapping preserves defensive, kicking, punting, returns and fumbles without fabricated totals", () => {
    const mappings = [
      ["def_tackles_solo", "soloTackles"],
      ["def_tackles_for_loss", "tacklesForLoss"],
      ["def_sacks", "sacks"],
      ["def_qb_hits", "QBHits"],
      ["def_interceptions", "defensiveInterceptions"],
      ["def_interception_yards", "interceptionYards"],
      ["def_pass_defended", "passesDefended"],
      ["def_tds", "defensiveTouchdowns"],
      ["fg_made", "fieldGoalsMade"],
      ["fg_att", "fieldGoalAttempts"],
      ["pat_made", "extraPointsMade"],
      ["pat_att", "extraPointAttempts"],
      ["pt_att", "punts"],
      ["pt_yards", "puntYards"],
      ["pt_inside_20", "puntsInside20"],
      ["kickoff_returns", "kickReturns"],
      ["kickoff_return_yards", "kickReturnYards"],
      ["punt_returns", "puntReturns"],
      ["punt_return_yards", "puntReturnYards"],
      ["fumbles_total", "fumbles"],
      ["fumbles_lost_total", "fumblesLost"],
      ["sacks_suffered", "sacksTaken"],
      ["sack_yards_lost", "sackYardsLost"],
    ];
    for (const [column, key] of mappings) {
      expect(weeklyMetrics({ [column]: "0" })).toMatchObject([
        { key, value: 0, displayValue: "0" },
      ]);
      expect(weeklyMetrics({ [column]: "0.5" }, true)).toMatchObject([
        { category: "team", key, value: 0.5 },
      ]);
    }
    expect(weeklyMetrics({})).toEqual([]);
    expect(weeklyMetrics({ sacks_suffered: "NA", sacks: "9" })).toMatchObject([
      { key: "sacksTaken", value: null },
    ]);
    expect(
      weeklyMetrics({
        fg_pct: "0.75",
        passing_epa: "10",
        passing_yards: "-10",
      }),
    ).toMatchObject([{ key: "passingYards", value: -10 }]);
  });
});
