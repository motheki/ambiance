/** Fixed DuckDB SQL models. No request-controlled identifiers; legacy my_db.nfl is untouched.
 * Grains: raw response observation; game; game/athlete/team; season/athlete; season/team.
 * All publication models and the cursor are rebuilt in the SAME bounded transaction.
 */
export const RAW = '"my_db"."football_raw"';
export const STAGE = '"my_db"."football_staging"';
export const ANALYTICS = '"my_db"."football_analytics"';
export const DDL = [
  ...[RAW, STAGE, ANALYTICS].map((s) => `CREATE SCHEMA IF NOT EXISTS ${s}`),
  `CREATE TABLE IF NOT EXISTS ${RAW}.documents (run_id VARCHAR NOT NULL, url VARCHAR NOT NULL, retrieved_at TIMESTAMPTZ NOT NULL, hash VARCHAR NOT NULL, status INTEGER NOT NULL, payload JSON)`,
  `CREATE TABLE IF NOT EXISTS ${RAW}.runs (run_id VARCHAR NOT NULL, started_at TIMESTAMPTZ NOT NULL, completed_at TIMESTAMPTZ NOT NULL, document_count INTEGER NOT NULL, game_count INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.writer (singleton INTEGER NOT NULL, epoch BIGINT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${ANALYTICS}.player_metrics (season INTEGER NOT NULL, season_type INTEGER NOT NULL, player_id VARCHAR NOT NULL, category VARCHAR NOT NULL, key VARCHAR NOT NULL, label VARCHAR, value DOUBLE)`,
  `CREATE TABLE IF NOT EXISTS ${ANALYTICS}.players (season INTEGER NOT NULL, id VARCHAR NOT NULL, team_id VARCHAR, name VARCHAR NOT NULL, position VARCHAR, name_key VARCHAR NOT NULL, payload JSON NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${ANALYTICS}.team_metrics (season INTEGER NOT NULL, season_type INTEGER NOT NULL, team_id VARCHAR NOT NULL, games INTEGER NOT NULL, wins INTEGER NOT NULL, losses INTEGER NOT NULL, ties INTEGER NOT NULL, points_for BIGINT, points_against BIGINT)`,
  `CREATE TABLE IF NOT EXISTS ${ANALYTICS}.team_boxscore_metrics (season INTEGER NOT NULL, season_type INTEGER NOT NULL, team_id VARCHAR NOT NULL, key VARCHAR NOT NULL, label VARCHAR, value DOUBLE)`,
  // Bootstrap is safe only when performed by the single orchestrated initializer.
  `INSERT INTO ${STAGE}.writer SELECT 1, 0 WHERE NOT EXISTS (SELECT 1 FROM ${STAGE}.writer)`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.checkpoints (season INTEGER NOT NULL, season_type INTEGER NOT NULL, index_hash VARCHAR NOT NULL, next_offset INTEGER NOT NULL, complete BOOLEAN NOT NULL, updated_at TIMESTAMPTZ NOT NULL, last_epoch BIGINT DEFAULT 0)`,
  `ALTER TABLE ${STAGE}.checkpoints ADD COLUMN IF NOT EXISTS last_epoch BIGINT DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.games (id VARCHAR NOT NULL, season INTEGER NOT NULL, season_type INTEGER NOT NULL, completed BOOLEAN NOT NULL, has_boxscore BOOLEAN NOT NULL, has_plays BOOLEAN NOT NULL, payload JSON NOT NULL, profile JSON NOT NULL, observed_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.teams (id VARCHAR NOT NULL, season INTEGER NOT NULL, payload JSON NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.players (id VARCHAR NOT NULL, season INTEGER NOT NULL, team_id VARCHAR, payload JSON NOT NULL, origin VARCHAR NOT NULL, observed_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.game_players (game_id VARCHAR NOT NULL, season INTEGER NOT NULL, season_type INTEGER NOT NULL, player_id VARCHAR NOT NULL, team_id VARCHAR NOT NULL, payload JSON NOT NULL, metrics JSON NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.game_teams (game_id VARCHAR NOT NULL, season INTEGER NOT NULL, season_type INTEGER NOT NULL, team_id VARCHAR NOT NULL, metrics JSON NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.season_player_stats (season INTEGER NOT NULL, season_type INTEGER NOT NULL, player_id VARCHAR NOT NULL, metrics JSON NOT NULL, source_url VARCHAR NOT NULL, observed_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.coverage (season INTEGER NOT NULL, season_type INTEGER NOT NULL, status VARCHAR NOT NULL, expected_games INTEGER, imported_games INTEGER NOT NULL, games_with_boxscore INTEGER NOT NULL, games_with_plays INTEGER NOT NULL, updated_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.validations (run_id VARCHAR NOT NULL, season INTEGER NOT NULL, code VARCHAR NOT NULL, severity VARCHAR NOT NULL, entity_id VARCHAR NOT NULL, detail VARCHAR NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ${STAGE}.capabilities (season INTEGER NOT NULL, entity_id VARCHAR NOT NULL, kind VARCHAR NOT NULL, status VARCHAR NOT NULL, observed_at TIMESTAMPTZ NOT NULL)`,
  `COMMENT ON TABLE ${RAW}.documents IS 'Append-only direct ESPN HTTP observations; retrieval time is not upstream modification time'`,
  `COMMENT ON TABLE ${STAGE}.coverage IS 'Indexed event counts versus imported summaries. Complete means index consumed, not all boxscores/plays available or independent corroboration'`,
];
/** Explicit additive stats only; percentages, averages, longest and ratings are never summed. */
export const ADDITIVE_KEYS = [
  "passingYards",
  "passingTouchdowns",
  "interceptions",
  "completions",
  "passingAttempts",
  "rushingYards",
  "rushingTouchdowns",
  "rushingAttempts",
  "receivingYards",
  "receivingTouchdowns",
  "receptions",
  "receivingTargets",
  "fumblesLost",
  "sacks",
  "totalTackles",
  "soloTackles",
  "defensiveInterceptions",
  "passesDefended",
  "fieldGoalsMade",
  "fieldGoalAttempts",
  "extraPointsMade",
  "extraPointAttempts",
  "punts",
  "puntYards",
  "kickReturns",
  "kickReturnYards",
  "puntReturns",
  "puntReturnYards",
  "sacksTaken",
  "sackYardsLost",
  "fumbles",
  "fumblesRecovered",
  "tacklesForLoss",
  "QBHits",
  "defensiveTouchdowns",
  "interceptionYards",
  "interceptionTouchdowns",
  "kickReturnTouchdowns",
  "puntReturnTouchdowns",
  "totalKickingPoints",
  "touchbacks",
  "puntsInside20",
] as const;
const additive = ADDITIVE_KEYS.map((k) => `'${k}'`).join(",");
export const MODELS = [
  `DELETE FROM ${ANALYTICS}.player_metrics WHERE season=$1`,
  `INSERT INTO ${ANALYTICS}.player_metrics
   SELECT p.season, p.season_type, p.player_id, j.value->>'category' AS category, j.value->>'key' AS key,
     any_value(j.value->>'label') AS label, sum(try_cast(j.value->>'value' AS DOUBLE)) AS value
   FROM ${STAGE}.game_players p, json_each(p.metrics) j
   WHERE p.season=$1 AND (j.value->>'key') IN (${additive}) GROUP BY 1,2,3,4,5`,
  `DELETE FROM ${ANALYTICS}.players WHERE season=$1`,
  `INSERT INTO ${ANALYTICS}.players
   WITH latest AS (
     SELECT * FROM ${STAGE}.players WHERE season=$1 QUALIFY row_number() OVER (PARTITION BY season,id ORDER BY CASE origin WHEN 'roster' THEN 0 ELSE 1 END, observed_at DESC, team_id) = 1
   ), stats AS (
     SELECT season,player_id,
       sum(value) FILTER (WHERE category='passing' AND key='passingYards') AS passing_yards,
       sum(value) FILTER (WHERE category='passing' AND key='passingTouchdowns') AS passing_tds,
       sum(value) FILTER (WHERE category='passing' AND key='interceptions') AS interceptions,
       sum(value) FILTER (WHERE category='rushing' AND key='rushingYards') AS rushing_yards,
       sum(value) FILTER (WHERE category='rushing' AND key='rushingTouchdowns') AS rushing_tds,
       sum(value) FILTER (WHERE category='receiving' AND key='receivingYards') AS receiving_yards,
       sum(value) FILTER (WHERE category='receiving' AND key='receivingTouchdowns') AS receiving_tds,
       sum(value) FILTER (WHERE category='receiving' AND key='receptions') AS receptions,
       sum(value) FILTER (WHERE category='receiving' AND key='receivingTargets') AS targets
     FROM ${ANALYTICS}.player_metrics WHERE season_type=2 GROUP BY season,player_id
   ), appearances AS (
     SELECT season,player_id,count(DISTINCT game_id)::INTEGER AS games FROM ${STAGE}.game_players WHERE season_type=2 GROUP BY season,player_id
   )
   SELECT p.season,p.id,p.team_id,p.payload->>'name' AS name,p.payload->>'position' AS position,
     lower(strip_accents(p.payload->>'name')) AS name_key,
     json_merge_patch(p.payload, json_object('games',a.games,'passingYards',s.passing_yards,'passingTds',s.passing_tds,
       'interceptions',s.interceptions,'rushingYards',s.rushing_yards,'rushingTds',s.rushing_tds,
       'receivingYards',s.receiving_yards,'receivingTds',s.receiving_tds,'receptions',s.receptions,'targets',s.targets)) AS payload
   FROM latest p LEFT JOIN stats s ON p.season=s.season AND p.id=s.player_id LEFT JOIN appearances a ON p.season=a.season AND p.id=a.player_id`,
  `DELETE FROM ${ANALYTICS}.team_boxscore_metrics WHERE season=$1`,
  `INSERT INTO ${ANALYTICS}.team_boxscore_metrics
   SELECT t.season,t.season_type,t.team_id,j.value->>'key',any_value(j.value->>'label'),sum(try_cast(j.value->>'value' AS DOUBLE))
   FROM ${STAGE}.game_teams t,json_each(t.metrics) j WHERE t.season=$1
   AND (j.value->>'key') IN (${additive},'firstDowns','firstDownsPassing','firstDownsRushing','firstDownsPenalty','totalOffensivePlays','totalYards','netPassingYards','totalDrives','turnovers','possessionTime') GROUP BY 1,2,3,4`,
  `COMMENT ON TABLE ${ANALYTICS}.team_boxscore_metrics IS 'Observed additive ESPN team boxscores; rates/percentages/longest are deliberately excluded'`,
  `DELETE FROM ${ANALYTICS}.team_metrics WHERE season=$1`,
  `INSERT INTO ${ANALYTICS}.team_metrics
   WITH results AS (
     SELECT season, season_type, payload->>'homeTeam' AS team_id,
       try_cast(payload->>'homeScore' AS INTEGER) AS points_for, try_cast(payload->>'awayScore' AS INTEGER) AS points_against
     FROM ${STAGE}.games WHERE completed
     UNION ALL
     SELECT season, season_type, payload->>'awayTeam', try_cast(payload->>'awayScore' AS INTEGER), try_cast(payload->>'homeScore' AS INTEGER)
     FROM ${STAGE}.games WHERE completed
   ) SELECT season,season_type,team_id,count(*)::INTEGER AS games,
     count(*) FILTER (WHERE points_for>points_against)::INTEGER AS wins,
     count(*) FILTER (WHERE points_for<points_against)::INTEGER AS losses,
     count(*) FILTER (WHERE points_for=points_against)::INTEGER AS ties,
     sum(points_for) AS points_for,sum(points_against) AS points_against
   FROM results WHERE season=$1 AND points_for IS NOT NULL AND points_against IS NOT NULL GROUP BY season,season_type,team_id`,
  `COMMENT ON TABLE ${ANALYTICS}.players IS 'One season/athlete. REG observed game totals only; absent stats unknown, not zero; no rating from partial coverage'`,
  `COMMENT ON TABLE ${ANALYTICS}.player_metrics IS 'Observed additive boxscore totals by season/type/athlete/category/key; not official season totals'`,
  `COMMENT ON TABLE ${ANALYTICS}.team_metrics IS 'Completed imported game results by season/type/team; incomplete coverage is reported separately'`,
];
export const VALIDATE_SQL = `SELECT
 (SELECT count(*) FROM (SELECT id FROM ${STAGE}.games GROUP BY id HAVING count(*)>1)) +
 (SELECT count(*) FROM (SELECT season,id FROM ${ANALYTICS}.players GROUP BY season,id HAVING count(*)>1)) +
 (SELECT count(*) FROM (SELECT game_id,player_id,team_id FROM ${STAGE}.game_players GROUP BY ALL HAVING count(*)>1)) +
 (SELECT count(*) FROM ${STAGE}.game_players p LEFT JOIN ${STAGE}.games g ON g.id=p.game_id WHERE g.id IS NULL) +
 (SELECT count(*) FROM ${STAGE}.coverage WHERE imported_games>expected_games) AS failures`;
