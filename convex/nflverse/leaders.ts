/** NFL season leaderboards, precomputed per published snapshot.
 *
 * Computing a leaderboard decodes every player total of a season (hundreds of
 * content pages), which is what made `questions.ask` and percentile peers slow.
 * After each publication `derived.buildSeason` stores the top rows of every
 * observable question metric; readers use the stored rows when they belong to
 * the active snapshot and compute live otherwise, so the result never depends
 * on whether the precompute has run. */
import { v, type Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { observation } from "../compact";
import { unpackJson } from "../pack";
import { Snapshot, type ActiveSeason } from "../read";
import { QUESTION_METRICS, type QuestionMetric } from "../../src/lib/nfl-question-catalog";

/** Rows kept per metric: enough for any leaderboard page or question. */
export const LEADER_ROWS = 25;
export const SEASON_TYPES = [2, 3] as const;
/** Metrics observable from season totals (enrichment metrics are not). */
export const LEADER_METRICS = QUESTION_METRICS.filter((m) => m.source !== "enrichment");

export const leaderRow = v.object({
  playerId: v.string(),
  name: v.string(),
  position: v.string(),
  /** Team abbreviation as published in the season's totals. */
  team: v.union(v.string(), v.null()),
  teamId: v.union(v.string(), v.null()),
  value: v.number(),
  games: v.union(v.number(), v.null()),
});
export type LeaderRow = Infer<typeof leaderRow>;
export const leaderMetric = v.object({ key: v.string(), rows: v.array(leaderRow) });
export type LeaderMetric = Infer<typeof leaderMetric>;

/** The ordering `questions.ask` uses for a descending leaderboard. */
export const leaderOrder = (a: { value: number; name: string; playerId: string }, b: typeof a) =>
  b.value - a.value || a.name.localeCompare(b.name) || a.playerId.localeCompare(b.playerId);

/** Top qualified rows of every leader metric, for both season types. */
export async function computeLeaders(
  reader: Snapshot,
): Promise<{ seasonType: number; metrics: LeaderMetric[] }[]> {
  const season = reader.ref.season;
  const totals = await reader.totals();
  const teams = new Map(
    (await reader.teams()).flatMap(({ team }) =>
      team.abbreviation ? [[team.abbreviation, team.id] as const] : [],
    ),
  );
  return SEASON_TYPES.map((seasonType) => ({
    seasonType,
    metrics: LEADER_METRICS.map((metric) => ({
      key: metric.key,
      rows: totals
        .flatMap((row) => {
          const value = observation(row, metric, seasonType, "", season);
          if (!value || !value.qualified) return [];
          const scope = row.scopes.find((s) => s.seasonType === seasonType && s.scopeTeam === "");
          return [
            {
              playerId: value.playerId,
              name: value.name,
              position: value.position,
              team: value.team,
              teamId: value.team ? (teams.get(value.team) ?? null) : null,
              value: value.value,
              games: scope?.games ?? null,
            },
          ];
        })
        .sort(leaderOrder)
        .slice(0, LEADER_ROWS),
    })),
  }));
}

/** The leaderboards a stored document holds. They rest packed (see ../pack); a
 * document stored before packing still carries `metrics` until
 * migrate:packDocuments has rewritten it. */
export function storedLeaderMetrics(doc: Doc<"footballLeaders">): LeaderMetric[] {
  if (doc.packed) return unpackJson<LeaderMetric[]>(doc.packed);
  if (!doc.metrics) throw new Error("LEADERS_UNREADABLE");
  return doc.metrics;
}

/** Stored leaders for the active snapshot, or a live computation. */
export async function seasonLeaders(
  ctx: QueryCtx,
  ref: ActiveSeason,
  seasonType: number,
): Promise<{ metrics: LeaderMetric[]; precomputed: boolean }> {
  const stored = await ctx.db
    .query("footballLeaders")
    .withIndex("by_season_and_type", (q) => q.eq("season", ref.season).eq("seasonType", seasonType))
    .unique();
  if (stored && stored.generation === ref._id)
    return { metrics: storedLeaderMetrics(stored), precomputed: true };
  const computed = await computeLeaders(new Snapshot(ctx, ref));
  return {
    metrics: computed.find((t) => t.seasonType === seasonType)?.metrics ?? [],
    precomputed: false,
  };
}

type Format = "int" | "dec1" | "pct1";
/** Headline leaderboards for the leaders page and the overviews. */
export const HEADLINE_LEADERS: { key: string; format: Format }[] = [
  { key: "passingYards", format: "int" },
  { key: "passingTds", format: "int" },
  { key: "completionPercentage", format: "pct1" },
  { key: "yardsPerPassAttempt", format: "dec1" },
  { key: "rushingYards", format: "int" },
  { key: "rushingTds", format: "int" },
  { key: "yardsPerCarry", format: "dec1" },
  { key: "receivingYards", format: "int" },
  { key: "receptions", format: "int" },
  { key: "receivingTds", format: "int" },
  { key: "sacks", format: "int" },
  { key: "defensiveInterceptions", format: "int" },
  { key: "soloTackles", format: "int" },
  { key: "fieldGoalsMade", format: "int" },
];
export const formatOf = (metric: QuestionMetric): Format =>
  HEADLINE_LEADERS.find((h) => h.key === metric.key)?.format ??
  (metric.denominator ? (metric.multiplier === 100 ? "pct1" : "dec1") : "int");
export const minimumOf = (metric: QuestionMetric): string | null =>
  metric.denominator
    ? `${metric.minimumSamples} ${metric.denominator === "receptions" ? "receptions" : "attempts"}`
    : null;

/** Competition ranks: ties share a rank and the next rank skips. */
export function ranked(rows: LeaderRow[], limit: number) {
  let rank = 0;
  let previous: number | undefined;
  return rows.slice(0, limit).map((row, i) => {
    if (row.value !== previous) rank = i + 1;
    previous = row.value;
    return { rank, ...row };
  });
}
