import { describe, expect, test } from "vite-plus/test";
import { percentileRank } from "../../src/lib/football/percentiles";
import {
  MIN_SPIDER_PEERS,
  SPIDER_AXES,
  spiderAxes,
  spiderGroup,
  spiderPeers,
} from "../../src/lib/football/spider";
import type { FootballMetric } from "../../src/lib/nfl-types";

const metric = (key: string, value: number | null, category = "passing"): FootballMetric => ({
  category,
  key,
  label: key,
  value,
  displayValue: value === null ? null : String(value),
});
const quarterback = (
  yards: number | null,
  attempts: number | null,
  completions: number | null,
  interceptions: number | null,
  games: number | null = 10,
) => ({
  position: "QB",
  games,
  summaryMetrics: [
    metric("passingYards", yards),
    metric("passingAttempts", attempts),
    metric("completions", completions),
    metric("interceptions", interceptions),
    metric("passingTouchdowns", 10),
    metric("rushingYards", 50, "rushing"),
  ],
});

describe("percentile rank", () => {
  test("uses mid-rank so ties neither win nor lose", () => {
    expect(percentileRank([1, 2, 3, 4], 4)).toBe(87.5);
    expect(percentileRank([1, 2, 3, 4], 1)).toBe(12.5);
    expect(percentileRank([5, 5, 5], 5)).toBe(50);
    expect(percentileRank([1, 2], 10)).toBe(100);
    expect(percentileRank([1, 2], 0)).toBe(0);
  });
  test("rejects missing inputs instead of ranking them as zero", () => {
    expect(() => percentileRank([], 1)).toThrow();
    expect(() => percentileRank([1], Number.NaN)).toThrow();
    expect(percentileRank([Number.NaN, 1, 3], 3)).toBe(75);
  });
});

describe("spider peer groups", () => {
  test("defensive roles are ranked against their own role only", () => {
    expect(spiderGroup("CB")).toBe("DB");
    expect(spiderGroup(" dt ")).toBe("DL");
    expect(spiderGroup("MLB")).toBe("LB");
    expect(spiderGroup("OT")).toBeUndefined();
    expect(spiderGroup(null)).toBeUndefined();
  });
  test("every group has at least five axes with unique keys", () => {
    for (const [group, axes] of Object.entries(SPIDER_AXES)) {
      expect(axes.length, group).toBeGreaterThanOrEqual(5);
      expect(new Set(axes.map((axis) => axis.key)).size, group).toBe(axes.length);
    }
  });
});

describe("spider axes", () => {
  const peers = spiderPeers("QB", 2025, [
    quarterback(4000, 500, 340, 10),
    quarterback(3500, 480, 300, 14),
    quarterback(3000, 450, 280, 8),
    quarterback(2500, 400, 250, 12),
    quarterback(2000, 300, 180, 9),
    quarterback(120, 20, 18, 0), // tiny sample: counted, but never a rate peer
    quarterback(9000, 900, 800, 1, null), // no recorded game: not a peer at all
    {
      position: "WR",
      games: 16,
      summaryMetrics: [metric("passingYards", 99999)],
    },
  ]);
  test("only players with a game in the group form the population", () => {
    expect(peers.players).toBe(6);
    expect(peers.distributions.passingYards).toEqual([120, 2000, 2500, 3000, 3500, 4000]);
    // The 20-attempt passer's 90% completion rate does not enter the rate pool.
    expect(peers.distributions.completionRate).toHaveLength(5);
    expect(Math.max(...peers.distributions.completionRate)).toBeLessThan(70);
  });
  test("ranks higher-is-better and inverts lower-is-better statistics", () => {
    const axes = spiderAxes(quarterback(4000, 500, 340, 10).summaryMetrics, peers);
    const byKey = Object.fromEntries(axes.map((axis) => [axis.key, axis]));
    expect(byKey.passingYards.percentile).toBe(92);
    expect(byKey.passingYards.display).toBe("4,000");
    expect(byKey.completionRate.display).toBe("68.0%");
    // Counts and per-play rates name their unit; a percentage already has one.
    expect(byKey.passingYards.unit).toBe("yds");
    expect(byKey.passingTouchdowns.unit).toBe("TD");
    expect(byKey.yardsPerAttempt.unit).toBe("yds/att");
    expect(byKey.completionRate.unit).toBeUndefined();
    expect(byKey.interceptionRate.unit).toBeUndefined();
    // 2.0% is the best (lowest) interception rate of the five qualified passers.
    expect(byKey.interceptionRate.display).toBe("2.0%");
    expect(byKey.interceptionRate.percentile).toBe(70);
    expect(byKey.interceptionRate.note).toContain("inverted");
  });
  test("an unqualified sample keeps its value but is not ranked", () => {
    const axes = spiderAxes(quarterback(120, 20, 18, 0).summaryMetrics, peers);
    const rate = axes.find((axis) => axis.key === "completionRate")!;
    expect(rate.display).toBe("90.0%");
    expect(rate.percentile).toBeNull();
    expect(rate.note).toBe("Below 50 attempts");
    expect(axes.find((axis) => axis.key === "passingYards")!.percentile).toBe(8);
  });
  test("missing statistics are unknown, never a zero rank", () => {
    const axes = spiderAxes(quarterback(null, null, null, null).summaryMetrics, peers);
    const yards = axes.find((axis) => axis.key === "passingYards")!;
    expect(yards).toMatchObject({
      display: "—",
      percentile: null,
      note: "Not recorded",
    });
    expect(yards.unit).toBeUndefined();
    expect(axes.find((axis) => axis.key === "yardsPerAttempt")!.percentile).toBeNull();
  });
  test("a distribution with too few peers is not ranked", () => {
    const thin = spiderPeers(
      "QB",
      1950,
      Array.from({ length: MIN_SPIDER_PEERS - 1 }, () => quarterback(1000, 100, 50, 5)),
    );
    const axes = spiderAxes(quarterback(1000, 100, 50, 5).summaryMetrics, thin);
    expect(axes.every((axis) => axis.percentile === null)).toBe(true);
    expect(axes[0].note).toBe("Too few peers");
  });
  test("provider enrichment categories never replace regular-season totals", () => {
    const axes = spiderAxes(
      [metric("passingYards", 77, "ngs_passing"), metric("passingYards", 4000)],
      peers,
    );
    expect(axes.find((axis) => axis.key === "passingYards")!.display).toBe("4,000");
  });
});
