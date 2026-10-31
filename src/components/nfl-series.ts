import type { FootballMetric, NflPlayer, PlayerProfile } from "@/lib/nfl-types";
import type { TrendSeries } from "@/components/nfl-ui";
const fields = [
  ["passingYards", "Passing yards"],
  ["passingTds", "Passing touchdowns"],
  ["rushingYards", "Rushing yards"],
  ["rushingTds", "Rushing touchdowns"],
  ["receivingYards", "Receiving yards"],
  ["receivingTds", "Receiving touchdowns"],
  ["receptions", "Receptions"],
  ["interceptions", "Interceptions"],
  ["games", "Games"],
] as const;
export function playerMetrics(player: NflPlayer): FootballMetric[] {
  return fields
    .filter(([key]) => player[key] !== null)
    .map(([key, label]) => ({
      category: "regular",
      key,
      label,
      value: player[key],
      displayValue: null,
    }));
}
export function careerSeries(stats: NflPlayer[]): TrendSeries[] {
  const sorted = [...stats].sort((a, b) => a.season - b.season);
  return fields.map(([key, label]) => ({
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
  return [...known].map(([key, metric]) => ({
    key,
    label: `${metric.label} · ${metric.category}`,
    points: rows.map((r) => ({
      label: r.label,
      value:
        r.metrics.find((m) => `${m.category}:${m.key}` === key)?.value ?? null,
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
  return metricSeries(
    (recent ? rows.slice(-5) : rows).map((row) => {
      const game = profile.games.find((g) => g.id === row.gameId);
      return {
        label: game
          ? `${game.seasonType} W${game.week}`
          : row.date.slice(0, 10),
        metrics: row.metrics,
      };
    }),
  );
}
