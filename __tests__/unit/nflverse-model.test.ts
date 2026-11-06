import { expect, test } from "bun:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { modelSource } from "../../scripts/nflverse/model";

async function local() {
  const instance = await DuckDBInstance.create(":memory:");
  const db = await instance.connect();
  return {
    db,
    close() {
      db.closeSync();
      instance.closeSync();
    },
  };
}
async function statements(name: string) {
  return (await modelSource(name)).split(/\n-- statement\n/);
}
test("serving SQL formats fractional heights and preserves unknown heights", async () => {
  const { db, close } = await local();
  try {
    await db.run(
      "CREATE TABLE player_candidates(height_inches DOUBLE,height VARCHAR); INSERT INTO player_candidates(height_inches) VALUES (73),(73.333333),(0)",
    );
    const sql = (await statements("before")).find((s) =>
      s.startsWith("UPDATE player_candidates SET height="),
    )!;
    await db.run(sql);
    const rows = (
      await db.runAndReadAll(
        "SELECT height FROM player_candidates ORDER BY height_inches DESC",
      )
    ).getRows();
    expect(rows).toEqual([[`6' 1.33"`], [`6' 1"`], [null]]);
  } finally {
    close();
  }
});
test("NGS model converts documented fractions without changing already-percent values", async () => {
  const { db, close } = await local();
  try {
    await db.run(
      "CREATE MACRO playerid(v) AS v; CREATE TABLE enrichment_observations(player_id VARCHAR,season INTEGER,category VARCHAR,key VARCHAR,label VARCHAR,value DOUBLE,asset_id VARCHAR,priority INTEGER)",
    );
    await db.run(
      "CREATE TABLE selected_ngs_rushing AS SELECT 'p' player_gsis_id,2025 season,0.25 rush_pct_over_expected,'asset' _asset_id; CREATE TABLE selected_ngs_passing AS SELECT 'p' player_gsis_id,2025 season,25.0 aggressiveness,'asset' _asset_id",
    );
    for (const sql of await statements("after"))
      if (
        sql.startsWith("INSERT INTO enrichment_observations SELECT") &&
        (sql.includes("'ngs_rushing_rush_pct_over_expected'") ||
          sql.includes("'ngs_passing_aggressiveness'"))
      )
        await db.run(sql);
    expect(
      (
        await db.runAndReadAll(
          "SELECT value FROM enrichment_observations ORDER BY category",
        )
      ).getRows(),
    ).toEqual([[25], [25]]);
  } finally {
    close();
  }
});
test("team summary SQL keeps traded-player observations scoped to each team", async () => {
  const { db, close } = await local();
  try {
    await db.run(
      "CREATE SCHEMA football_staging; CREATE SCHEMA football_analytics; CREATE TABLE football_staging.game_players(season INTEGER,season_type INTEGER,player_id VARCHAR,team_id VARCHAR,metrics JSON); CREATE TABLE football_analytics.players(season INTEGER,id VARCHAR,payload JSON); CREATE TABLE football_analytics.team_players(season INTEGER,team_id VARCHAR,player_id VARCHAR,payload JSON)",
    );
    await db.run(
      "INSERT INTO football_analytics.players VALUES(2025,'p','{}')",
    );
    for (const [team, value] of [
      ["a", 3],
      ["b", 7],
    ] as const) {
      await db.run(
        "INSERT INTO football_staging.game_players VALUES(2025,2,'p',$1,$2)",
        [
          team,
          JSON.stringify([
            { category: "defensive", key: "soloTackles", value },
          ]),
        ],
      );
      await db.run(
        "INSERT INTO football_analytics.team_players VALUES(2025,$1,'p','{}')",
        [team],
      );
    }
    const sql = await statements("after");
    const start = sql.findIndex((s) =>
      s.startsWith("CREATE TEMP TABLE summary_keys"),
    );
    const end = sql.findIndex((s) =>
      s.startsWith("CREATE TABLE nflverse_meta.source_usage"),
    );
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    for (const statement of sql.slice(start, end)) await db.run(statement);
    expect(
      (
        await db.runAndReadAll(
          "SELECT (payload->'summaryMetrics'->0->>'value')::DOUBLE FROM football_analytics.players",
        )
      ).getRows(),
    ).toEqual([[10]]);
    expect(
      (
        await db.runAndReadAll(
          "SELECT (payload->'summaryMetrics'->0->>'value')::DOUBLE FROM football_analytics.team_players ORDER BY team_id",
        )
      ).getRows(),
    ).toEqual([[3], [7]]);
  } finally {
    close();
  }
});
