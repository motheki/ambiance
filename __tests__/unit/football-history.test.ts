import { expect, test } from "bun:test";
import { createNflStore } from "../../src/lib/nfl-store";
import type { SqlClient } from "../../src/lib/motherduck";
import {
  CAREER_METRICS_SQL,
  PLAYER_GAMES_SQL,
  PLAYER_SEASONS_SQL,
  TEAM_HISTORY_SQL,
  recordMetrics,
} from "../../src/lib/football/history";
import { ADDITIVE_KEYS } from "../../src/lib/football/sql";
import { parseSummary } from "../../src/lib/football/parse";
import { summary } from "../fixtures/football";

const parsed = parseSummary(summary(), 2025, 2, "401");
const player = parsed.playerStats[0].player;
const gameMetrics = parsed.playerStats[0].metrics;
const environment = {
  AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
  AMBIANCE_MOTHERDUCK_DATABASE: "my_db",
  AMBIANCE_MOTHERDUCK_TOKEN: "test",
};
function fixture(overrides = new Map<string, Record<string, unknown>[]>()) {
  const statements: { sql: string; values?: unknown[] }[] = [];
  const rows = new Map<string, Record<string, unknown>[]>([
    [
      PLAYER_SEASONS_SQL,
      [
        { season: 2025, payload: player },
        { season: 2024, payload: { ...player, season: 2024 } },
      ],
    ],
    [
      PLAYER_GAMES_SQL,
      [
        {
          game_id: "401",
          season: 2025,
          date: parsed.game.date,
          metrics: JSON.stringify(gameMetrics),
        },
      ],
    ],
    [
      CAREER_METRICS_SQL,
      [
        { category: "passing", key: "passingYards", label: "YDS", value: 500 },
        { category: "rushing", key: "rushingYards", label: "YDS", value: null },
      ],
    ],
    [
      TEAM_HISTORY_SQL,
      [
        {
          season: 2025,
          games: 1,
          wins: 1,
          losses: 0,
          ties: 0,
          points_for: 24,
          points_against: 20,
        },
      ],
    ],
    ...overrides,
  ]);
  const client: SqlClient = {
    connect: async () => {},
    end: async () => {},
    query: async (sql, values) => {
      statements.push({ sql, values });
      if (rows.has(sql)) return { rows: rows.get(sql)! };
      if (sql.includes("duckdb_tables()")) return { rows: [{ count: 1 }] };
      if (sql.includes("SELECT DISTINCT season"))
        return { rows: [{ season: 2025 }] };
      if (sql.includes(".players WHERE id=$1 AND season=$2"))
        return { rows: values?.[1] === 2025 ? [{ payload: player }] : [] };
      if (sql.includes(".teams WHERE id=$1"))
        return { rows: [{ season: 2025, payload: parsed.teams[0] }] };
      if (sql.includes("SELECT payload FROM") && sql.includes(".games"))
        return { rows: [{ payload: parsed.game }] };
      if (sql.includes("SELECT metrics,source_url"))
        return {
          rows: [
            {
              metrics: [
                {
                  category: "passing",
                  key: "passingYards",
                  label: "Yards",
                  value: 9999,
                  displayValue: "9999",
                },
              ],
              source_url: "https://sports.core.api.espn.com/statistics",
              observed_at: "2026-10-31",
            },
          ],
        };
      return { rows: [] };
    },
  };
  return {
    store: createNflStore({ environment, clientFactory: () => client }),
    statements,
  };
}
test("player history is bounded, selected-season games and explicitly partial REG career totals", async () => {
  const f = fixture();
  const p = await f.store.getPlayerProfile("1", 2025);
  expect(p?.seasonStats.map((s) => s.season)).toEqual([2025, 2024]);
  expect(p?.gameStats).toEqual([
    {
      gameId: "401",
      date: parsed.game.date,
      season: 2025,
      metrics: gameMetrics,
    },
  ]);
  expect(p?.careerMetrics[0].value).toBe(500);
  expect(p?.careerMetrics[1].value).toBeNull();
  expect(p?.careerCoverage).toBe("partial");
  expect(p?.metrics.find((m) => m.category === "season:passing")?.value).toBe(
    9999,
  );
  expect(f.statements.find((s) => s.sql === PLAYER_GAMES_SQL)?.values).toEqual([
    "1",
    2025,
  ]);
  expect(
    f.statements.find((s) => s.sql === CAREER_METRICS_SQL)?.values,
  ).toEqual(["1"]);
  expect(f.statements[0].sql).toBe("BEGIN TRANSACTION");
  expect(f.statements.at(-1)?.sql).toBe("COMMIT");
});
test("career SQL sums only known counting stats, never rates or separate provider season totals", () => {
  for (const key of ADDITIVE_KEYS)
    expect(CAREER_METRICS_SQL).toContain(`'${key}'`);
  for (const key of [
    "passerRating",
    "completionPercentage",
    "yardsPerPassAttempt",
    "longestReception",
  ])
    expect(CAREER_METRICS_SQL).not.toContain(`'${key}'`);
  expect(CAREER_METRICS_SQL).toContain("season_type=2");
  expect(CAREER_METRICS_SQL).toContain("GROUP BY category,key");
  expect(CAREER_METRICS_SQL).not.toContain("season_player_stats");
  expect(CAREER_METRICS_SQL).toContain("LIMIT 201");
});
test("history overflow fails closed rather than silently presenting truncated career data", async () => {
  for (const [sql, rows] of [
    [
      PLAYER_SEASONS_SQL,
      Array.from({ length: 111 }, () => ({ season: 2025, payload: player })),
    ],
    [PLAYER_GAMES_SQL, Array.from({ length: 41 }, () => ({}))],
    [CAREER_METRICS_SQL, Array.from({ length: 201 }, () => ({}))],
  ] as [string, Record<string, unknown>[]][]) {
    const f = fixture(new Map([[sql, rows]]));
    await expect(f.store.getPlayerProfile("1", 2025)).rejects.toThrow();
    expect(f.statements.at(-1)?.sql).toBe("ROLLBACK");
  }
});
test("missing requested player season explicitly falls back; empty observed history produces empty arrays", async () => {
  expect(await fixture().store.getPlayerProfile("1", 2020)).toMatchObject({
    player: { season: 2025 },
    seasonFallback: { requested: 2020, selected: 2025 },
  });
  const f = fixture(
    new Map([
      [PLAYER_GAMES_SQL, []],
      [CAREER_METRICS_SQL, []],
    ]),
  );
  const p = await f.store.getPlayerProfile("1", 2025);
  expect(p?.gameStats).toEqual([]);
  expect(p?.careerMetrics).toEqual([]);
  expect(p?.careerCoverage).toBe("partial");
});
test("team history returns partial REG records without turning season into a metric", async () => {
  const f = fixture();
  const p = await f.store.getTeamProfile("21", 2025);
  expect(p?.seasonHistory[0].season).toBe(2025);
  expect(p?.seasonHistory[0].metrics.find((m) => m.key === "wins")?.value).toBe(
    1,
  );
  expect(p?.historyCoverage).toBe("partial");
  expect(TEAM_HISTORY_SQL).toContain("season_type=2");
  expect(TEAM_HISTORY_SQL).toContain("LIMIT 111");
  expect(recordMetrics({ season: 2025, wins: 0, points_for: null })).toEqual([
    {
      category: "record",
      key: "wins",
      label: "wins",
      value: 0,
      displayValue: "0",
    },
    {
      category: "record",
      key: "points_for",
      label: "points for",
      value: null,
      displayValue: null,
    },
  ]);
});
