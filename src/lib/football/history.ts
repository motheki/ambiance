import type { FootballMetric } from "../nfl-types";
import { ADDITIVE_KEYS, ANALYTICS, STAGE } from "./sql";

// Fixed SQL and allowlisted additive keys. Never combine core season totals with
// boxscores, or include PRE/POST observations in regular-season career totals.
export const CAREER_METRICS_SQL = `SELECT category,key,any_value(label) AS label,sum(value) AS value
FROM ${ANALYTICS}.player_metrics
WHERE player_id=$1 AND season_type=2 AND key IN (${ADDITIVE_KEYS.map((k) => `'${k}'`).join(",")})
GROUP BY category,key ORDER BY category,key LIMIT 201`;
export const PLAYER_SEASONS_SQL = `SELECT season,payload FROM ${ANALYTICS}.players WHERE id=$1 ORDER BY season DESC LIMIT 111`;
export const PLAYER_GAMES_SQL = `SELECT p.game_id,g.season,g.payload->>'date' AS date,p.metrics
FROM ${STAGE}.game_players p JOIN ${STAGE}.games g ON g.id=p.game_id AND g.season=p.season
WHERE p.player_id=$1 AND p.season=$2 ORDER BY date,p.game_id LIMIT 41`;
export const TEAM_HISTORY_SQL = `SELECT season,games,wins,losses,ties,points_for,points_against
FROM ${ANALYTICS}.team_metrics WHERE team_id=$1 AND season_type=2 ORDER BY season DESC LIMIT 111`;
export function metricRows(rows: Record<string, unknown>[]): FootballMetric[] {
  return rows.map((r) => ({
    category: String(r.category),
    key: String(r.key),
    label: String(r.label),
    value: r.value === null ? null : Number(r.value),
    displayValue: r.value === null ? null : String(r.value),
  }));
}
export function recordMetrics(row: Record<string, unknown>): FootballMetric[] {
  return ["games", "wins", "losses", "ties", "points_for", "points_against"]
    .filter((key) => key in row)
    .map((key) => ({
      category: "record",
      key,
      label: key.replaceAll("_", " "),
      value: row[key] === null ? null : Number(row[key]),
      displayValue: row[key] === null ? null : String(row[key]),
    }));
}
