import type { FootballMetric, NflPlayer, PlayerProfile } from "@/lib/nfl-types";
import type { TrendSeries } from "@/components/nfl-ui";
import { orderMetrics } from "@/components/nfl-order";
import {
  PLAYER_SUMMARY_FIELDS as fields,
  relevantMetrics,
  metricLabel,
  metricCategoryLabel,
  positionGroup,
} from "@/lib/football/position-metrics";

const headlineKeys: Record<string, readonly string[]> = {
  DEF: ["soloTackles", "sacks", "defensiveInterceptions", "passesDefended"],
  K: ["fieldGoalsMade", "fieldGoalAttempts", "extraPointsMade"],
  P: ["punts", "puntYards", "puntsInside20"],
  OL: ["offenseSnaps"],
  LS: ["specialTeamsSnaps"],
};
export function playerMetrics(
  player: NflPlayer,
  details: FootballMetric[] = player.summaryMetrics ?? [],
): FootballMetric[] {
  const summary = relevantMetrics(
    fields
      .filter(
        ([key]) =>
          typeof player[key] === "number" && Number.isFinite(player[key]),
      )
      .map(([key, label]) => ({
        category: "regular",
        key,
        label,
        value: player[key],
        displayValue: null,
      })),
    player.position,
  );
  if (summary.some((metric) => metric.key !== "games")) return summary;
  const preferred = headlineKeys[positionGroup(player.position) ?? ""] ?? [];
  const rank = (metric: FootballMetric) => {
    const index = preferred.indexOf(metric.key);
    return index < 0 ? preferred.length : index;
  };
  return [
    ...summary,
    ...relevantMetrics(details, player.position)
      .filter(
        (metric) =>
          metric.key !== "games" &&
          !metric.category.startsWith("season:") &&
          metric.value !== null,
      )
      .sort((a, b) => rank(a) - rank(b)),
  ].slice(0, 8);
}
export function careerSeries(
  stats: NflPlayer[],
  position?: string,
): TrendSeries[] {
  const sorted = [...stats].sort((a, b) => a.season - b.season);
  const allowed = new Set(
    relevantMetrics(
      fields.map(([key, label]) => ({
        key,
        label,
        category: "regular",
        value: stats.some((player) => player[key]) ? 1 : 0,
        displayValue: null,
      })),
      position,
    ).map((metric) => metric.key),
  );
  return fields
    .filter(([key]) => allowed.has(key))
    .map(([key, label]) => ({
      key,
      label,
      points: sorted.map((p) => ({ label: String(p.season), value: p[key] })),
    }));
}
export function metricSeries(
  rows: { label: string; metrics: FootballMetric[] }[],
): TrendSeries[] {
  const known = new Map<string, FootballMetric>();
  rows.forEach((r) =>
    r.metrics.forEach((m) => known.set(`${m.category}:${m.key}`, m)),
  );
  const indexed = rows.map(
    (row) =>
      new Map(
        row.metrics.map((metric) => [
          `${metric.category}:${metric.key}`,
          metric.value,
        ]),
      ),
  );
  return orderMetrics([...known.values()]).map((metric) => ({
    key: `${metric.category}:${metric.key}`,
    label: `${metricLabel(metric)} · ${metricCategoryLabel(metric.category)}`,
    points: rows.map((r, index) => ({
      label: r.label,
      value: indexed[index].get(`${metric.category}:${metric.key}`) ?? null,
    })),
  }));
}
export function playerGameSeries(
  profile: PlayerProfile,
  recent = false,
): TrendSeries[] {
  const rows = [...(profile.gameStats ?? [])].sort(
    (a, b) => a.date.localeCompare(b.date) || a.gameId.localeCompare(b.gameId),
  );
  const games = new Map(profile.games.map((game) => [game.id, game]));
  return metricSeries(
    (recent ? rows.slice(-5) : rows).map((row) => {
      const game = games.get(row.gameId);
      return {
        label: game
          ? `${game.seasonType} W${game.week}`
          : row.date.slice(0, 10),
        metrics: relevantMetrics(row.metrics, profile.player?.position),
      };
    }),
  );
}
