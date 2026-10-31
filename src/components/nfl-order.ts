import type { FootballMetric, NflGame, NflPlayer } from "@/lib/nfl-types";
import {
  positionGroup,
  relevantMetrics,
} from "@/lib/football/position-metrics";

// Rank familiar counting statistics before specialist rates and measurements.
const commonKeys = [
  "wins",
  "losses",
  "ties",
  "pointsFor",
  "pointsAgainst",
  "totalYards",
  "passingYards",
  "passingTouchdowns",
  "passingTds",
  "passerRating",
  "completions",
  "passingAttempts",
  "interceptions",
  "rushingYards",
  "rushingTouchdowns",
  "rushingTds",
  "rushingAttempts",
  "receivingYards",
  "receivingTouchdowns",
  "receivingTds",
  "receptions",
  "targets",
  "receivingTargets",
  "soloTackles",
  "sacks",
  "tacklesForLoss",
  "defensiveInterceptions",
  "passesDefended",
  "fieldGoalsMade",
  "fieldGoalAttempts",
  "extraPointsMade",
  "punts",
  "puntYards",
  "games",
  "offenseSnaps",
  "defenseSnaps",
  "specialTeamsSnaps",
];
const advancedKeys = [
  "pfr_rushing_yac",
  "pfr_rushing_yac_att",
  "pfr_rushing_brk_tkl",
  "ngs_rushing_rush_yards_over_expected",
  "ngs_rushing_rush_yards_over_expected_per_att",
  "ngs_receiving_avg_yac",
  "pfr_receiving_yac",
  "ngs_receiving_avg_yac_above_expectation",
  "ngs_receiving_avg_separation",
  "pfr_receiving_adot",
  "ngs_receiving_catch_percentage",
  "ngs_passing_completion_percentage_above_expectation",
  "ngs_passing_avg_time_to_throw",
  "ngs_passing_avg_intended_air_yards",
  "pfr_passing_pressure_pct",
  "pfr_passing_on_tgt_pct",
  "pfr_defensive_prss",
  "pfr_defensive_hrry",
  "pfr_defensive_cmp_percent",
  "pfr_defensive_rat",
];
const ranks = new Map(
  [...commonKeys, ...advancedKeys].map((key, index) => [key, index]),
);

export function orderMetrics(
  metrics: FootballMetric[],
  position?: string,
): FootballMetric[] {
  const group = positionGroup(position);
  const roleRank = (metric: FootballMetric) =>
    (group === "WR" || group === "TE") &&
    (metric.category.endsWith("receiving") ||
      /^(?:receiv|reception|target)/.test(metric.key))
      ? -1
      : 0;
  return [...metrics].sort(
    (a, b) =>
      Number(a.value === null) - Number(b.value === null) ||
      roleRank(a) - roleRank(b) ||
      (ranks.get(a.key) ?? 1000) - (ranks.get(b.key) ?? 1000),
  );
}

export function advancedMetrics(
  metrics: FootballMetric[],
  position?: string,
): FootballMetric[] {
  return orderMetrics(
    relevantMetrics(metrics, position).filter(
      (metric) =>
        /^(?:ngs|pfr)_/.test(metric.category) && metric.value !== null,
    ),
    position,
  );
}

const roleOrder = ["QB", "RB", "WR", "TE", "DEF", "K", "P", "OL", "LS"];
const roleRank = (player: NflPlayer) => {
  const index = roleOrder.indexOf(positionGroup(player.position) ?? "");
  return index === -1 ? roleOrder.length : index;
};
function involvement(player: NflPlayer): number {
  const group = positionGroup(player.position);
  if (group === "QB") return player.passingYards ?? 0;
  if (group === "RB")
    return (player.rushingYards ?? 0) + (player.receivingYards ?? 0);
  if (group === "WR" || group === "TE") return player.receivingYards ?? 0;
  const preferred =
    group === "DEF"
      ? ["defenseSnaps", "soloTackles"]
      : group === "K"
        ? ["fieldGoalAttempts"]
        : group === "P"
          ? ["punts"]
          : group === "OL"
            ? ["offenseSnaps"]
            : ["specialTeamsSnaps"];
  for (const key of preferred) {
    const value = player.summaryMetrics?.find(
      (metric) => metric.key === key,
    )?.value;
    if (value !== null && value !== undefined) return value;
  }
  return player.games ?? 0;
}
export function comparePlayers(a: NflPlayer, b: NflPlayer): number {
  return (
    roleRank(a) - roleRank(b) ||
    involvement(b) - involvement(a) ||
    (b.games ?? 0) - (a.games ?? 0) ||
    a.name.localeCompare(b.name)
  );
}
export function orderPlayers(players: NflPlayer[]): NflPlayer[] {
  return [...players].sort(comparePlayers);
}

/** Never treat an incomplete or unscored record as a loss or completed result. */
export function splitGames(games: NflGame[], asOfDate?: string) {
  const boundary =
    asOfDate ??
    games
      .filter((game) => game.completed)
      .map((game) => game.date.slice(0, 10))
      .sort()
      .at(-1) ??
    "";
  const previous = games
    .filter((game) => game.completed)
    .sort((a, b) => b.date.localeCompare(a.date));
  const upcoming = games
    .filter((game) => !game.completed && game.date.slice(0, 10) >= boundary)
    .sort((a, b) => a.date.localeCompare(b.date));
  const unresolved = games
    .filter((game) => !game.completed && game.date.slice(0, 10) < boundary)
    .sort((a, b) => b.date.localeCompare(a.date));
  return { previous, upcoming, unresolved };
}

/** Use schedule dates rather than calendar week numbers (PRE/REG/POST restart). */
export function defaultGameWeeks(games: NflGame[], asOfDate?: string) {
  const { previous, upcoming, unresolved } = splitGames(games, asOfDate);
  const selection = (game?: NflGame) => ({
    type: game?.seasonType ?? "",
    week: game ? String(game.week) : "",
  });
  return {
    scores: selection(previous[0] ?? unresolved[0]),
    schedule: selection(upcoming[0]),
  };
}
