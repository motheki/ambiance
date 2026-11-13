import type { FootballMetric, NflPlayer } from "../../src/lib/nfl-types";
import { QUESTION_METRICS } from "../../src/lib/nfl-question-catalog";
import { relevantMetrics } from "../../src/lib/football/position-metrics";
import { number } from "./model_values";

// Canonical additive WEEK columns only. Do not sum percentages, longest plays,
// provider season summaries, or enrichment rates into these observations.
const COLUMNS: [string, string, ...string[]][] = [
  ["passing", "completions", "completions"],
  ["passing", "passingAttempts", "attempts"],
  ["passing", "passingYards", "passing_yards"],
  ["passing", "passingTouchdowns", "passing_tds"],
  ["passing", "interceptions", "passing_interceptions", "interceptions"],
  ["passing", "sacksTaken", "sacks_suffered", "sacks"],
  ["passing", "sackYardsLost", "sack_yards_lost", "sack_yards"],
  ["rushing", "rushingAttempts", "carries"],
  ["rushing", "rushingYards", "rushing_yards"],
  ["rushing", "rushingTouchdowns", "rushing_tds"],
  ["receiving", "receptions", "receptions"],
  ["receiving", "receivingTargets", "targets"],
  ["receiving", "receivingYards", "receiving_yards"],
  ["receiving", "receivingTouchdowns", "receiving_tds"],
  ["fumbles", "fumbles", "fumbles_total"],
  ["fumbles", "fumblesLost", "fumbles_lost_total"],
  ["defensive", "soloTackles", "def_tackles_solo"],
  ["defensive", "tacklesForLoss", "def_tackles_for_loss"],
  ["defensive", "sacks", "def_sacks"],
  ["defensive", "QBHits", "def_qb_hits"],
  ["defensive", "defensiveInterceptions", "def_interceptions"],
  ["defensive", "interceptionYards", "def_interception_yards"],
  ["defensive", "passesDefended", "def_pass_defended"],
  ["defensive", "defensiveTouchdowns", "def_tds"],
  ["kicking", "fieldGoalsMade", "fg_made"],
  ["kicking", "fieldGoalAttempts", "fg_att"],
  ["kicking", "extraPointsMade", "pat_made"],
  ["kicking", "extraPointAttempts", "pat_att"],
  ["punting", "punts", "pt_att"],
  ["punting", "puntYards", "pt_yards"],
  ["punting", "puntsInside20", "pt_inside_20"],
  ["returns", "kickReturns", "kickoff_returns"],
  ["returns", "kickReturnYards", "kickoff_return_yards"],
  ["returns", "puntReturns", "punt_returns"],
  ["returns", "puntReturnYards", "punt_return_yards"],
  ["fantasy", "fantasyPoints", "fantasy_points"],
];
// Decode this fixed catalog once, not once per metric in every weekly appearance.
const metricColumns = COLUMNS.map(([category, key, ...columns]) => ({
  category,
  key,
  columns,
}));
const labels = new Map(
  QUESTION_METRICS.filter((m) => m.source === "core").map((m) => [
    m.observedKey,
    m.label,
  ]),
);
export function metric(
  category: string,
  key: string,
  value: number | null,
  label?: string,
): FootballMetric {
  if (value !== null && !Number.isFinite(value))
    throw new Error(`Non-finite aggregate: ${key}`);
  return {
    category,
    key,
    label: label ?? labels.get(key) ?? key.replace(/([a-z])([A-Z])/g, "$1 $2"),
    value,
    displayValue: value === null ? null : String(value),
  };
}
export function weeklyMetrics(
  row: Record<string, string>,
  team = false,
  make: typeof metric = metric,
): FootballMetric[] {
  const result: FootballMetric[] = [];
  for (const { category, key, columns } of metricColumns) {
    if (team && category === "fantasy") continue;
    // An explicitly missing value in the current column is not replaced by a
    // legacy column. Alternate names support older WEEK releases, not merging.
    for (const column of columns) {
      if (!Object.hasOwn(row, column)) continue;
      result.push(make(team ? "team" : category, key, number(row[column])));
      break;
    }
  }
  return result;
}
/** Production-only, season-local immutable facts. Most appearances repeat the
 * same zeros/nulls; sharing them avoids hundreds of thousands of retained DTOs.
 * The pure model keeps independent objects for compatibility with its callers. */
export function cachedMetric(): typeof metric {
  type CatalogEntry = {
    defaultLabel: string;
    labels: Map<string, Map<number | null, FootballMetric>>;
  };
  // Nested keys avoid allocating a serialized [category, key, label] on every
  // lookup. Explicit default labels and omitted labels still share one fact.
  const cache = new Map<string, Map<string, CatalogEntry>>();
  return (category, key, value, label) => {
    let categoryCache = cache.get(category);
    if (!categoryCache) cache.set(category, (categoryCache = new Map()));
    let entry = categoryCache.get(key);
    if (!entry) {
      entry = {
        defaultLabel:
          labels.get(key) ?? key.replace(/([a-z])([A-Z])/g, "$1 $2"),
        labels: new Map(),
      };
      categoryCache.set(key, entry);
    }
    const resolvedLabel = label ?? entry.defaultLabel;
    let values = entry.labels.get(resolvedLabel);
    if (!values) entry.labels.set(resolvedLabel, (values = new Map()));
    let result = values.get(value);
    if (!result) {
      result = Object.freeze(metric(category, key, value, resolvedLabel));
      values.set(value, result);
    }
    return result;
  };
}
export function sumMetrics(
  rows: FootballMetric[][],
  make: typeof metric = metric,
): FootballMetric[] {
  // Accumulate scalars, then format each total once. Constructing a complete DTO
  // (including display strings) on every addition created millions of temporary
  // objects during a season refresh. Never mutate the caller's weekly metrics.
  const sums = new Map<
    string,
    Pick<FootballMetric, "category" | "key" | "label" | "value">
  >();
  for (const metrics of rows)
    for (const m of metrics) {
      const id = `${m.category}/${m.key}`;
      const previous = sums.get(id);
      const value =
        m.value === null
          ? (previous?.value ?? null)
          : previous?.value == null
            ? m.value
            : previous.value + m.value;
      if (value !== null && !Number.isFinite(value))
        throw new Error(`Non-finite aggregate: ${m.key}`);
      if (previous) {
        previous.value = value;
        previous.label = m.label;
      } else
        sums.set(id, {
          category: m.category,
          key: m.key,
          label: m.label,
          value,
        });
    }
  return [...sums.values()]
    .map((m) => make(m.category, m.key, m.value, m.label))
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category) || a.key.localeCompare(b.key),
    );
}
export function valueOf(
  metrics: FootballMetric[],
  key: string,
  category?: string,
): number | null {
  return (
    metrics.find((m) => m.key === key && (!category || m.category === category))
      ?.value ?? null
  );
}
const PLAYER_FIELDS = {
  passingYards: "passingYards",
  passingTds: "passingTouchdowns",
  interceptions: "interceptions",
  rushingYards: "rushingYards",
  rushingTds: "rushingTouchdowns",
  receivingYards: "receivingYards",
  receivingTds: "receivingTouchdowns",
  receptions: "receptions",
  targets: "receivingTargets",
  fantasyPoints: "fantasyPoints",
} as const;
export function playerTotals(
  player: NflPlayer,
  rows: FootballMetric[][],
  make: typeof metric = metric,
): NflPlayer {
  const totals = sumMetrics(rows, make);
  const result = { ...player, games: rows.length || null, rating: null };
  for (const [field, key] of Object.entries(PLAYER_FIELDS))
    result[field as keyof typeof PLAYER_FIELDS] = valueOf(totals, key);
  result.summaryMetrics = relevantMetrics(totals, player.position);
  return result;
}
/** Derived observations require aligned inputs for every recorded appearance. */
export function hasInputs(
  rows: FootballMetric[][],
  category: string,
  keys: string[],
): boolean {
  return (
    rows.length > 0 &&
    rows.every((row) =>
      keys.every((key) => valueOf(row, key, category) !== null),
    )
  );
}
export function passingRating(rows: FootballMetric[][]): FootballMetric[] {
  const keys = [
    "completions",
    "passingAttempts",
    "passingYards",
    "passingTouchdowns",
    "interceptions",
  ];
  if (!hasInputs(rows, "passing", keys)) return [];
  const totals = sumMetrics(rows);
  const [completions, attempts, yards, touchdowns, interceptions] = keys.map(
    (k) => valueOf(totals, k)!,
  );
  if (
    attempts <= 0 ||
    completions < 0 ||
    completions > attempts ||
    touchdowns < 0 ||
    interceptions < 0
  )
    return [];
  const cap = (n: number) => Math.max(0, Math.min(2.375, n));
  const rating =
    ((cap((completions / attempts - 0.3) * 5) +
      cap((yards / attempts - 3) * 0.25) +
      cap((touchdowns / attempts) * 20) +
      cap(2.375 - (interceptions / attempts) * 25)) /
      6) *
    100;
  return [
    {
      ...metric(
        "derived",
        "passerRating",
        rating,
        "Passer rating (observed REG games)",
      ),
      displayValue: rating.toFixed(1),
    },
  ];
}
