import { describe, expect, it, vi } from "vitest";
import {
  loadPlayerStats,
  loadPlayers,
  NFLVERSE_BASE,
  nflLoadPlan,
  parseNflSeason,
} from "../src/lib/nflread";
import {
  rateNflPlayers,
  transformNflSeason,
  validateNflDataset,
  type NflRawSeason,
} from "../src/lib/nfl-transform";
import { main, parseNflImportArgs } from "../scripts/import-nfl";

export function rawSeason(): NflRawSeason {
  return {
    season: 2025,
    updatedAt: "2026-10-31T00:00:00.000Z",
    sources: [
      {
        name: "NFLverse rosters",
        url: nflLoadPlan("rosters", { season: 2025 }).url,
        retrievedAt: "2026-10-31T00:00:00.000Z",
        rows: 1,
        license: "CC-BY-4.0",
      },
    ],
    players: [
      {
        gsis_id: "p1",
        display_name: "One",
        height: 74,
        weight: 220,
        latest_team: "PRIVATE",
        status: "PRIVATE",
        privateDraft: "NEVER",
      },
    ],
    rosters: [
      {
        gsis_id: "p1",
        season: 2025,
        team: "LA",
        full_name: "One",
        position: "QB",
        week: 18,
        status: "ACT",
        jersey_number: 0,
      },
    ],
    playerStats: [
      {
        player_id: "p1",
        season: 2025,
        season_type: "REG",
        games: 4,
        fantasy_points: 20,
        passing_yards: 100,
        passing_interceptions: 2,
      },
    ],
    teams: [
      {
        team_abbr: "LA",
        team_name: "Los Angeles Rams",
        team_conf: "NFC",
        team_division: "NFC West",
      },
    ],
    schedules: [
      {
        game_id: "2025_01_X_LA",
        season: 2025,
        week: 1,
        game_type: "REG",
        gameday: "2025-09-01",
        home_team: "LA",
        away_team: "LA",
        home_score: 0,
        away_score: null,
      },
    ],
  };
}

describe("NFLverse loader contracts", () => {
  it("matches actual upstream release names, formats and summary levels", () => {
    const cases = [
      ["players", {}, "players/players.parquet"],
      ["teams", {}, "teams/teams_colors_logos.parquet"],
      ["rosters", { season: 2026 }, "rosters/roster_2026.parquet"],
      ["schedules", { season: 2025 }, "schedules/games.parquet"],
      [
        "player_stats",
        { season: 2025, summaryLevel: "reg" },
        "stats_player/stats_player_reg_2025.parquet",
      ],
      [
        "player_stats",
        { season: 2026, summaryLevel: "reg+post" },
        "stats_player/stats_player_regpost_2026.parquet",
      ],
      [
        "team_stats",
        { season: 2025 },
        "stats_team/stats_team_week_2025.parquet",
      ],
      ["pbp", { season: 2025 }, "pbp/play_by_play_2025.parquet"],
      ["snap_counts", { season: 2025 }, "snap_counts/snap_counts_2025.parquet"],
      [
        "weekly_rosters",
        { season: 2025 },
        "weekly_rosters/roster_weekly_2025.parquet",
      ],
      [
        "nextgen_stats",
        { season: 2026, statType: "receiving" },
        "nextgen_stats/ngs_receiving.parquet",
      ],
      ["rosters", { season: 2025, format: "csv" }, "rosters/roster_2025.csv"],
      [
        "nextgen_stats",
        { season: 2026, format: "csv" },
        "nextgen_stats/ngs_passing.csv.gz",
      ],
    ] as const;
    for (const [name, options, path] of cases)
      expect(nflLoadPlan(name, options).url).toBe(NFLVERSE_BASE + path);
    expect(nflLoadPlan("nextgen_stats", { season: 2026 }).sql).toContain(
      "WHERE TRY_CAST(season AS INTEGER) = 2026",
    );
    expect(
      nflLoadPlan("rosters", { season: 2025, format: "csv" }).sql,
    ).toContain("all_varchar=true");
  });
  it("rejects unsupported names, malformed seasons and URL/SQL injection", () => {
    expect(() => nflLoadPlan("__proto__" as never)).toThrow();
    expect(() => nflLoadPlan("rosters", { season: 2025.5 })).toThrow();
    expect(() => nflLoadPlan("snap_counts", { season: 2011 })).toThrow();
    expect(() =>
      nflLoadPlan("nextgen_stats", {
        season: 2025,
        statType: "passing');drop" as never,
      }),
    ).toThrow();
    expect(() => nflLoadPlan("players", { format: "json" as never })).toThrow();
    expect(() => nflLoadPlan("players", { season: 2025 })).toThrow();
    expect(() =>
      nflLoadPlan("rosters", { season: 2025, summaryLevel: "reg" }),
    ).toThrow();
  });
  it("strictly bounds the public season query", () => {
    for (const q of [
      "season=",
      "season=2025.0",
      "season=02025",
      "season=2027",
      "season=2025&season=2026",
      "season=2025&x=1",
      "season=+2025",
      "season=2e3",
    ])
      expect(() => parseNflSeason(new URLSearchParams(q))).toThrow();
    expect(parseNflSeason(new URLSearchParams())).toBeUndefined();
    expect(parseNflSeason(new URLSearchParams("season=2026"))).toBe(2026);
  });
  it("bulk TS loaders execute allowlisted SQL and preserve raw upstream rows", async () => {
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [{ gsis_id: "one" }] }),
    };
    expect(await loadPlayers(client)).toEqual([{ gsis_id: "one" }]);
    await loadPlayerStats(client, 2026, "reg");
    expect(client.query).toHaveBeenLastCalledWith(
      expect.stringContaining("stats_player_reg_2026.parquet"),
    );
  });
});

describe("public season transformation", () => {
  it("only projects contract fields, preserves zero versus missing, and never leaks private fields", () => {
    const d = transformNflSeason(rawSeason());
    expect(d.players[0]).toMatchObject({
      id: "p1",
      height: `6'2\"`,
      jersey: 0,
      interceptions: 2,
      receivingYards: null,
      rating: null,
      team: "LA",
    });
    expect(d.games[0]).toMatchObject({ homeScore: 0, awayScore: null });
    expect(JSON.stringify(d)).not.toMatch(
      /PRIVATE|privateDraft|latest_team|birth_date/,
    );
    expect(() => validateNflDataset({ ...d, secret: "leak" })).toThrow();
    expect(() =>
      validateNflDataset({
        ...d,
        players: [{ ...d.players[0], draft: "leak" }],
      }),
    ).toThrow();
  });
  it("deduplicates trades by roster week and uses upstream season totals once", () => {
    const raw = rawSeason();
    raw.rosters.push({ ...raw.rosters[0], week: 1, full_name: "Old Name" });
    const d = transformNflSeason(raw);
    expect(d.players).toHaveLength(1);
    expect(d.players[0].name).toBe("One");
    expect(d.players[0].passingYards).toBe(100);
    raw.playerStats.push(raw.playerStats[0]);
    expect(() => transformNflSeason(raw)).toThrow();
  });
  it("excludes upstream null-ID aggregate buckets and deduplicates team aliases", () => {
    const raw = rawSeason();
    raw.playerStats.push({
      season: 2025,
      season_type: "REG",
      player_id: null,
      games: 272,
      passing_yards: 0,
    });
    raw.teams.push({ ...raw.teams[0], team_abbr: "LAR" });
    const dataset = transformNflSeason(raw);
    expect(dataset.players).toHaveLength(1);
    expect(dataset.teams).toHaveLength(1);
    expect(dataset.teams[0].id).toBe("LA");
  });
  it("uses stable upstream alternate IDs when GSIS is empty, never name-only IDs", () => {
    const raw = rawSeason();
    raw.playerStats = [];
    raw.rosters[0].gsis_id = "";
    raw.rosters[0].smart_id = "upstream-id";
    expect(transformNflSeason(raw).players[0].id).toBe("smart:upstream-id");
    delete raw.rosters[0].smart_id;
    expect(() => transformNflSeason(raw)).toThrow();
  });
  it("does not substitute previous-season stats or current directory team/status", () => {
    const raw = rawSeason();
    raw.playerStats[0].season = 2024;
    expect(() => transformNflSeason(raw)).toThrow();
    raw.playerStats = [];
    expect(transformNflSeason(raw).players[0]).toMatchObject({
      passingYards: null,
      fantasyPoints: null,
      rating: null,
    });
  });
  it("midrank ties use all eligible same-position players; small/unsupported cohorts stay null", () => {
    const base = transformNflSeason(rawSeason()).players[0];
    const players = [0, 10, 10, 20].map((n, i) => ({
      ...base,
      id: String(i),
      fantasyPoints: n,
    }));
    const rated = rateNflPlayers([
      ...players,
      { ...base, id: "short", games: 2, fantasyPoints: 100 },
      { ...base, id: "null", fantasyPoints: null },
      { ...base, id: "ol", position: "OL" },
      { ...base, id: "rb", position: "RB" },
    ]);
    expect(rated.map((p) => p.rating)).toEqual([
      0,
      50,
      50,
      100,
      null,
      null,
      null,
      null,
    ]);
  });
  it("fails rather than truncates >4000 players, rejects corrupt/nonfinite payloads", () => {
    const raw = rawSeason();
    raw.rosters = Array.from({ length: 4001 }, (_, i) => ({
      ...raw.rosters[0],
      gsis_id: `p${i}`,
    }));
    expect(() => transformNflSeason(raw)).toThrow();
    const d = transformNflSeason(rawSeason());
    d.players[0].fantasyPoints = Infinity;
    expect(() => validateNflDataset(d)).toThrow();
  });
});

it("CLI is offline by default and requires exact explicit apply confirmation", async () => {
  expect(parseNflImportArgs([]).apply).toBe(false);
  for (const args of [
    ["--apply"],
    ["--apply", "--confirm-database", "ambiance"],
    ["--apply", "--dry-run", "--confirm-database", "my_db"],
    ["--seasons", "2025,2025"],
  ])
    expect(() => parseNflImportArgs(args)).toThrow();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await main([], {});
  expect(log).toHaveBeenCalledWith(expect.stringContaining("offline-dry-run"));
  log.mockRestore();
});
